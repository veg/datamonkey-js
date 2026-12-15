var error = require(__dirname + " /../../lib/error.js"),
  helpers = require(__dirname + "/../../lib/helpers.js"),
  logger = require("../../lib/logger"),
  newick = require("../../lib/newick"),
  setup = require(__dirname + "/../../config/setup.js");

var mongoose = require("mongoose"),
  Msa = mongoose.model("Msa"),
  FADE = mongoose.model("Fade");

var redis = require("redis"),
  client = redis.createClient({ host: setup.redisHost, port: setup.redisPort });

exports.form = function (req, res) {
  var post_to = "/fade";
  res.render("fade/form.ejs", { post_to: post_to });
};

/**
 * Parses the uploaded alignment and saves a Fade document. When `submit` is
 * true the job is sent to the cluster right away (API path); otherwise the
 * user continues to the root selection page.
 */
function createFade(req, res, submit) {
  var connect_callback = function (data) {
    if (data == "connected") {
      logger.log("connected");
    }
  };

  var fn = req.files.files.file,
    fade = new FADE(),
    postdata = req.body,
    datatype = 2,
    gencodeid = 1;

  fade.mail = postdata.mail;

  Msa.parseFile(fn, datatype, gencodeid, function (err, msa) {
    if (err) {
      res.json(500, { error: err });
      return;
    }

    // Check if msa exceeds limitations
    if (msa.sites > fade.max_sites) {
      var error =
        "Site limit exceeded! Sites must be less than " + fade.max_sites;
      logger.error(error);
      res.json(500, { error: error });
      return;
    }

    if (msa.sequences > fade.max_sequences) {
      var error =
        "Sequence limit exceeded! Sequences must be less than " +
        fade.max_sequences;
      logger.error(error);
      res.json(500, { error: error });
      return;
    }

    fade.msa = msa;

    if (submit) {
      var tree = postdata.tagged_nwk_tree || msa.nj || "",
        root_node = (postdata.root_node || "").trim(),
        invalid = tree
          ? newick.validateRoot(tree, root_node)
          : "No tree is available for this alignment.";
      if (invalid) {
        logger.error(invalid);
        res.json(400, { error: invalid });
        return;
      }
      fade.status = fade.status_stack[0];
      fade.tagged_nwk_tree = tree;
      fade.root_node = newick.isRooted(tree) ? "" : root_node;
    }
    fade.number_of_grid_points = postdata.number_of_grid_points;
    fade.number_of_mcmc_chains = postdata.number_of_mcmc_chains;
    fade.length_of_each_chain = postdata.length_of_each_chain;
    fade.number_of_burn_in_samples = postdata.number_of_burn_in_samples;
    fade.number_of_samples = postdata.number_of_samples;
    fade.concentration_of_dirichlet_prior =
      postdata.concentration_of_dirichlet_prior;
    fade.substitution_model = postdata.substitution_model;
    fade.posterior_estimation_method = postdata.posterior_estimation_method;

    fade.save(function (err, fade_result) {
      if (err) {
        logger.error("fade save failed");
        logger.error(err);
        res.json(500, { error: err });
        return;
      }

      function move_cb(err, result) {
        if (err) {
          logger.error(err);
          logger.error("fade rename failed");
          res.json(500, { error: err });
        } else if (submit) {
          res.json(200, {
            analysis: fade,
            upload_redirect_path: fade.upload_redirect_path,
          });
          FADE.submitJob(fade_result, connect_callback);
        } else {
          res.json(200, fade);
        }
      }

      helpers.moveSafely(req.files.files.file, fade_result.filepath, move_cb);
    });
  });
}

/**
 * Upload and submit in one step (API). The tree defaults to the NJ tree.
 * app.post('/fade', fade.invoke);
 */
exports.invoke = function (req, res) {
  createFade(req, res, true);
};

/**
 * First step of the web flow: store the alignment and options without
 * submitting. app.post('/fade/uploadfile', fade.uploadFile);
 */
exports.uploadFile = function (req, res) {
  createFade(req, res, false);
};

/**
 * Trees the user can pick from for a given job. The user's own tree is
 * preferred when present.
 */
function treesFor(fade) {
  var msa = fade.msa[0] || {};
  return { user: msa.usertree || "", nj: msa.nj || "" };
}

/**
 * Second step: choose the tree and its root.
 * app.get('/fade/:id/select-root', fade.selectRoot);
 */
exports.selectRoot = function (req, res) {
  FADE.findOne({ _id: req.params.id }, function (err, fade) {
    if (err || !fade) {
      res.json(404, error.errorResponse("Invalid ID : " + req.params.id));
    } else if (fade.status) {
      res.redirect("/fade/" + fade._id);
    } else {
      res.render("fade/select_root.ejs", { fade: fade, trees: treesFor(fade) });
    }
  });
};

/**
 * Validates the chosen tree and root, then submits the job.
 * app.post('/fade/:id/select-root', fade.invokeFade);
 */
exports.invokeFade = function (req, res) {
  var postdata = req.body,
    id = req.params.id;

  FADE.findOne({ _id: id }, function (err, fade) {
    if (err || !fade) {
      return res.json(404, { error: "Invalid ID : " + id });
    }
    if (fade.status) {
      return res.json(400, { error: "This job has already been submitted." });
    }

    // The tree comes from the stored alignment, never from the client.
    var trees = treesFor(fade),
      which = postdata.tree === "nj" ? "nj" : "user",
      tree = trees[which];

    if (!tree) {
      return res.json(400, {
        error: "The selected tree is not available for this alignment.",
      });
    }

    var root_node = (postdata.root_node || "").trim(),
      invalid = newick.validateRoot(tree, root_node);
    if (invalid) {
      return res.json(400, { error: invalid });
    }

    // Claim the job atomically so a repeated POST cannot submit it twice.
    FADE.findOneAndUpdate(
      { _id: id, status: { $in: [null, ""] } },
      {
        $set: {
          tagged_nwk_tree: tree,
          root_node: newick.isRooted(tree) ? "" : root_node,
          status: fade.status_stack[0],
        },
      },
      { new: true },
      function (err, result) {
        if (err) {
          logger.error(err);
          return res.json(500, { error: "Unable to save the job." });
        }
        if (!result) {
          return res.json(400, {
            error: "This job has already been submitted.",
          });
        }
        res.json(200, {
          fade: result,
          upload_redirect_path: result.upload_redirect_path,
        });
        FADE.submitJob(result, function (data) {
          if (data == "connected") {
            logger.log("connected");
          }
        });
      }
    );
  });
};

exports.getPage = function (req, res) {
  // Find the analysis
  var fadeid = req.params.id;

  //Return all results
  FADE.findOne({ _id: fadeid }, function (err, fade) {
    if (err || !fade) {
      res.json(500, error.errorResponse("Invalid ID : " + fadeid));
    } else if (!fade.status) {
      // Uploaded but never submitted: the root still has to be chosen
      res.redirect("/fade/" + fade._id + "/select-root");
    } else {
      // Should return results page
      res.render("fade/jobpage.ejs", { job: fade });
    }
  });
};

/**
 * Returns log txt file
 * app.get('/fade/:id/log.txt', fade.getLog);
 */
exports.getLog = function (req, res) {
  var id = req.params.id;

  //Return all results
  FADE.findOne({ _id: id }, function (err, fade) {
    if (err || !fade) {
      winston.info(err);
      res.json(500, error.errorResponse("invalid id : " + id));
    } else {
      res.set({ "Content-Disposition": 'attachment; filename="log.txt"' });
      res.set({ "Content-type": "text/plain" });
      res.send(fade.last_status_msg);
    }
  });
};

/**
 * cancels existing job
 * app.get('/fade/:id/cancel', fade.cancel);
 */
exports.cancel = function (req, res) {
  var id = req.params.id;

  //Return all results
  FADE.findOne({ _id: id }, function (err, fade) {
    if (err || !fade) {
      winston.info(err);
      res.json(500, error.errorResponse("invalid id : " + id));
    } else {
      fade.cancel(function (err, success) {
        if (success) {
          res.json(200, { success: "yes" });
        } else {
          res.json(500, { success: "no" });
        }
      });
    }
  });
};

exports.resubscribePendingJobs = function (req, res) {
  FADE.subscribePendingJobs();
};

exports.getMSAFile = function (req, res) {
  var id = req.params.id,
    name = req.params.name;

  var options = {};

  FADE.findOne({ _id: id }, function (err, fade) {
    res.sendFile(fade.filepath, options, function (err) {
      if (err) {
        res.status(err.status).end();
      }
    });
  });
};

exports.fasta = function (req, res) {
  var id = req.params.id;

  FADE.findOne({ _id: id }, function (err, fade) {
    if (err || !fade) {
      winston.info(err);
      res.json(500, error.errorReponse("invalid id : " + id));
    }
    Msa.deliverFasta(fade.filepath)
      .then((value) => {
        res.json(200, { fasta: value });
      })
      .catch((err) => {
        winston.info(err);
        res.json(500, { error: "Unable to deliver fasta." });
      });
  });
};

exports.getUsage = function (req, res) {
  client.get(FADE.cachePath(), function (err, data) {
    try {
      res.json(200, JSON.parse(data));
    } catch (err) {
      winston.info(err);
    }
  });
};
