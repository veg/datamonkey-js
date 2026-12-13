var should = require("should"),
  newick = require("../lib/newick");

describe("newick helpers", function () {
  var unrooted = "(A:0.1,B:0.2,(C:0.3,D:0.4):0.5);";
  var rooted = "((A:0.1,B:0.2):0.3,(C_1:0.3,D|x:0.4):0.5);";

  it("lists leaf names", function () {
    newick.leafNames(unrooted).should.eql(["A", "B", "C", "D"]);
    newick.leafNames(rooted).should.eql(["A", "B", "C_1", "D|x"]);
  });

  it("ignores comments, tags and quoted labels", function () {
    newick
      .leafNames("('a b':1[x],(C{TEST}:1,D:2):3,E:1);")
      .should.eql(["a b", "C", "D", "E"]);
  });

  it("only offers leaves FADE can accept as a root", function () {
    newick
      .selectableLeaves("(A,'b c',(C,D)Internal);")
      .should.eql(["A", "C", "D"]);
  });

  it("detects rooted trees by the top-level child count", function () {
    newick.isRooted(rooted).should.be.true();
    newick.isRooted(unrooted).should.be.false();
  });

  it("throws on malformed trees", function () {
    (function () {
      newick.parseNewick("(A,B");
    }).should.throw(/Malformed/);
    (function () {
      newick.parseNewick("");
    }).should.throw(/Malformed/);
  });

  describe("validateRoot", function () {
    it("accepts a rooted tree without a root_node", function () {
      should(newick.validateRoot(rooted, "")).be.null();
    });
    it("rejects an unrooted tree without a root_node", function () {
      newick.validateRoot(unrooted, "").should.match(/requires a rooted tree/);
      newick.validateRoot(unrooted, undefined).should.match(/rooted/);
    });
    it("accepts an unrooted tree with a leaf root_node", function () {
      should(newick.validateRoot(unrooted, "C")).be.null();
    });
    it("rejects names that are not leaves", function () {
      newick.validateRoot(unrooted, "Z").should.match(/not a leaf/);
      newick.validateRoot("(A,B,(C,D)E);", "E").should.match(/not a leaf/);
    });
    it("rejects names with unsafe characters", function () {
      newick
        .validateRoot("(A,B,('C D',E));", "C D")
        .should.match(/may only contain/);
      newick
        .validateRoot(unrooted, "A;rm -rf")
        .should.match(/may only contain/);
    });
    it("reports unreadable trees", function () {
      newick.validateRoot("(A,B", "A").should.match(/Malformed/);
    });
    it("handles many unclosed comment brackets in linear time", function () {
      var start = Date.now();
      newick
        .validateRoot("(" + "[{".repeat(100000) + "A,B,C);", "A")
        .should.be.a.String();
      (Date.now() - start).should.be.below(1000);
    });
  });
});
