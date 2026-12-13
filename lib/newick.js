/**
 * Small newick helpers shared by the FADE route and the root-selection form.
 * Branch lengths, [comments] and {tags} are ignored; only topology and
 * labels matter here.
 */

var ROOT_NAME_PATTERN = /^[A-Za-z0-9_.|-]+$/;

// Drop [comments] and {tags} in one linear pass. An unterminated bracket
// keeps the rest of the string, as the regex version did.
function stripAnnotations(text) {
  var out = "",
    i = 0,
    unclosed = {}; // once a closer is missing, it is missing for the rest
  while (i < text.length) {
    var c = text[i],
      close = c === "[" ? "]" : c === "{" ? "}" : null;
    if (close && !unclosed[close]) {
      var end = text.indexOf(close, i + 1);
      if (end !== -1) {
        i = end + 1;
        continue;
      }
      unclosed[close] = true;
    }
    out += c;
    i++;
  }
  return out;
}

function parseNewick(nwk) {
  var s = stripAnnotations(String(nwk || ""))
    .replace(/\s+/g, " ")
    .trim();
  var pos = 0;

  function fail(msg) {
    throw new Error(
      "Malformed newick tree: " + msg + " (position " + pos + ")"
    );
  }

  function readLabel() {
    var start = pos;
    if (s[pos] === "'") {
      pos++;
      while (pos < s.length && !(s[pos] === "'" && s[pos + 1] !== "'")) {
        pos += s[pos] === "'" ? 2 : 1;
      }
      if (s[pos] !== "'") fail("unterminated quoted label");
      pos++;
      return s.slice(start + 1, pos - 1).replace(/''/g, "'");
    }
    while (pos < s.length && ",():;".indexOf(s[pos]) === -1) pos++;
    return s.slice(start, pos).trim();
  }

  function parseNode() {
    var node = { name: "", children: [] };
    if (s[pos] === "(") {
      pos++;
      node.children.push(parseNode());
      while (s[pos] === ",") {
        pos++;
        node.children.push(parseNode());
      }
      if (s[pos] !== ")") fail("expected ')'");
      pos++;
    }
    node.name = readLabel();
    if (s[pos] === ":") {
      pos++;
      readLabel();
    }
    return node;
  }

  if (!s) fail("empty tree");
  var root = parseNode();
  if (s[pos] === ";") pos++;
  if (pos < s.length) fail("unexpected trailing text");
  return root;
}

function leafNames(nwk) {
  var names = [];
  (function walk(node) {
    if (node.children.length) node.children.forEach(walk);
    else names.push(node.name);
  })(parseNewick(nwk));
  return names;
}

function isValidRootName(name) {
  return typeof name === "string" && ROOT_NAME_PATTERN.test(name);
}

/** Leaf names that can be passed to FADE as --root. */
function selectableLeaves(nwk) {
  return leafNames(nwk).filter(isValidRootName);
}

/** A tree is rooted when its top level has exactly two children. */
function isRooted(nwk) {
  return parseNewick(nwk).children.length === 2;
}

/**
 * Returns an error message if `nwk` cannot be submitted to FADE with
 * `rootNode`, or null if it can.
 */
function validateRoot(nwk, rootNode) {
  var rooted;
  try {
    rooted = isRooted(nwk);
  } catch (e) {
    return e.message;
  }
  if (rooted) return null;
  if (!rootNode) {
    return "FADE requires a rooted tree. This tree is unrooted, so choose an outgroup leaf to root it on.";
  }
  if (!isValidRootName(rootNode)) {
    return "The root name may only contain letters, digits and the characters _ . | -";
  }
  if (leafNames(nwk).indexOf(rootNode) === -1) {
    return "The chosen root is not a leaf of the selected tree.";
  }
  return null;
}

module.exports = {
  parseNewick: parseNewick,
  leafNames: leafNames,
  selectableLeaves: selectableLeaves,
  isRooted: isRooted,
  isValidRootName: isValidRootName,
  validateRoot: validateRoot,
};
