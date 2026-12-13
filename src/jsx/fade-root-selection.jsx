var React = require("react");
var ReactDOM = require("react-dom");
var d3 = require("d3");
var _ = require("underscore");

var newick = require("../../lib/newick");
var TreeBtnGroup = require("./tree_btn_group.jsx");

var ROOT_COLOR = "#d9534f";

/**
 * Lets the user pick the tree FADE runs on and the leaf that roots it.
 * FADE is directional, so the root is always an explicit choice.
 */
class FadeRootSelection extends React.Component {
  constructor(props) {
    super(props);

    this.phylotree = d3.layout
      .phylotree("#tree-body")
      .size([this.props.height, this.props.width]);

    this.state = {
      which: this.props.userTree ? "user" : "nj",
      root: "",
    };
  }

  componentDidMount() {
    this.drawTree();
  }

  componentDidUpdate(prevProps, prevState) {
    if (prevState.which !== this.state.which) {
      this.drawTree();
    } else {
      this.styleTree();
    }
  }

  currentNwk() {
    return this.state.which === "user"
      ? this.props.userTree
      : this.props.njTree;
  }

  // Leaves FADE accepts as a root; also what the select box lists.
  leaves() {
    try {
      return newick.selectableLeaves(this.currentNwk());
    } catch (e) {
      return [];
    }
  }

  isRooted() {
    try {
      return newick.isRooted(this.currentNwk());
    } catch (e) {
      return false;
    }
  }

  styleNode = (element, data) => {
    var chosen = !data.children && data.name === this.state.root;
    element.select("circle").style("fill", chosen ? ROOT_COLOR : "");
    element
      .select("text")
      .style("fill", chosen ? ROOT_COLOR : "")
      .style("font-weight", chosen ? "bold" : "");
    if (!data.children && newick.isValidRootName(data.name)) {
      element.style("cursor", "pointer").on("click", () => {
        this.chooseRoot(data.name);
      });
    }
  };

  styleTree() {
    var self = this;
    d3.select("#tree_container")
      .selectAll("g.node")
      .each(function (d) {
        self.styleNode(d3.select(this), d);
      });
  }

  drawTree() {
    var tree = this.phylotree;
    d3.select("#tree_container").select("svg").remove();
    var svg = d3
      .select("#tree_container")
      .append("svg")
      .attr("width", this.props.width)
      .attr("height", this.props.height);

    tree.branch_length(null);
    tree.branch_name(null);
    tree.node_span("equal");
    tree.options({ "draw-size-bubbles": false }, false);
    tree.options({ "left-right-spacing": "fit-to-size" }, false);
    tree.options({ selectable: false, reroot: false, hide: false }, false);
    tree.style_nodes(this.styleNode);

    try {
      tree(this.currentNwk()).svg(svg).layout();
      _.delay(tree.placenodes().update, 100);
    } catch (e) {
      d3.select("#tree_container")
        .append("div")
        .attr("class", "alert alert-danger")
        .text("This tree could not be drawn: " + e.message);
    }
  }

  chooseRoot(name) {
    this.setState({ root: name });
  }

  chooseTree(which) {
    if (which !== this.state.which) {
      this.setState({ which: which, root: "" });
    }
  }

  canSubmit() {
    return this.isRooted() || this.state.root !== "";
  }

  submit() {
    this.props.onSubmit(
      this.state.which,
      this.isRooted() ? "" : this.state.root
    );
  }

  render() {
    var leaves = this.leaves(),
      rooted = this.isRooted(),
      multipleTrees = this.props.userTree && this.props.njTree;

    return (
      <div>
        <p>
          FADE tests for directional selection, so it needs to know which
          direction along the tree is forward in time. An unrooted tree has no
          such direction. Choose an outgroup leaf (a sequence that is known to
          branch off before the others) to root the tree on.
        </p>

        <div className="row">
          <TreeBtnGroup tree={this.phylotree} />
          {multipleTrees ? (
            <div
              className="btn-group btn-group-toggle"
              style={{ paddingLeft: "2rem" }}
            >
              <button
                type="button"
                id="fade-user-tree"
                className={
                  "btn btn-sm btn-light" +
                  (this.state.which === "user" ? " active" : "")
                }
                onClick={() => this.chooseTree("user")}
              >
                User Defined Tree
              </button>
              <button
                type="button"
                id="fade-nj-tree"
                className={
                  "btn btn-sm btn-light" +
                  (this.state.which === "nj" ? " active" : "")
                }
                onClick={() => this.chooseTree("nj")}
              >
                Neighbor Joining Tree
              </button>
            </div>
          ) : null}
        </div>

        <div id="tree-body">
          <div id="tree_container" className="tree-widget" />
        </div>

        {rooted ? (
          <div className="alert alert-success" id="fade-rooted-note">
            This tree is already rooted, so no outgroup needs to be chosen.
          </div>
        ) : (
          <div className="form-group" id="fade-root-chooser">
            <label htmlFor="fade-root-select">
              Outgroup (root) leaf, or click a leaf in the tree
            </label>
            <select
              id="fade-root-select"
              className="form-control"
              value={this.state.root}
              onChange={(e) => this.chooseRoot(e.target.value)}
            >
              <option value="">Select a leaf...</option>
              {leaves.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <p id="fade-root-status" style={{ marginTop: "0.5rem" }}>
              {this.state.root ? (
                <span>
                  The tree will be rooted on{" "}
                  <b style={{ color: ROOT_COLOR }}>{this.state.root}</b>.
                </span>
              ) : (
                <span>No root chosen yet.</span>
              )}
            </p>
          </div>
        )}

        <button
          id="fade-root-submit-button"
          className="dm-continue-btn btn float-right"
          disabled={!this.canSubmit()}
          onClick={() => this.submit()}
        >
          Run Analysis <span className="fa fa-play" />
        </button>
        <div style={{ paddingBottom: "30px" }} />
      </div>
    );
  }
}

function render_fade_root_selection(
  element,
  userTree,
  njTree,
  onSubmit,
  height,
  width
) {
  ReactDOM.render(
    <FadeRootSelection
      userTree={userTree}
      njTree={njTree}
      onSubmit={onSubmit}
      height={height}
      width={width}
    />,
    document.getElementById(element)
  );
}

module.exports = render_fade_root_selection;
module.exports.FadeRootSelection = FadeRootSelection;
