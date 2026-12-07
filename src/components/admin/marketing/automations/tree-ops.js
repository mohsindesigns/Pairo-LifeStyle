// Immutable operations on the editor tree (see flow-model.js for the format).
// A sequence path is an array: [] is the main path; [...seqPath, index, "yes"|"no"] is a branch
// of the condition at `index` in the sequence at `seqPath`.

import { newStepId, flattenTree } from "./flow-model";

export function getSeq(tree, path) {
  let seq = tree;
  for (let i = 0; i < path.length; i += 2) {
    const node = seq?.[path[i]];
    if (!node || node.type !== "condition") return null;
    seq = node[path[i + 1]] || [];
  }
  return seq;
}

export function updateSeq(tree, path, fn) {
  if (!path.length) return fn(tree);
  const [index, branch, ...rest] = path;
  return tree.map((n, i) => (i === index ? { ...n, [branch]: updateSeq(n[branch] || [], rest, fn) } : n));
}

/** { node, seqPath, index } for a step id, or null. */
export function findNode(tree, id, seqPath = []) {
  for (let i = 0; i < (tree || []).length; i += 1) {
    const n = tree[i];
    if (n.id === id) return { node: n, seqPath, index: i };
    if (n.type === "condition") {
      const y = findNode(n.yes, id, [...seqPath, i, "yes"]);
      if (y) return y;
      const no = findNode(n.no, id, [...seqPath, i, "no"]);
      if (no) return no;
    }
  }
  return null;
}

export function updateNode(tree, id, patch) {
  const hit = findNode(tree, id);
  if (!hit) return tree;
  return updateSeq(tree, hit.seqPath, (seq) => seq.map((n) => (n.id === id ? { ...n, ...(typeof patch === "function" ? patch(n) : patch) } : n)));
}

export function defaultConfig(type) {
  switch (type) {
    case "email":
      return { subject: "", preheader: "", blocks: [], design: null };
    case "wait":
      return { mode: "duration", amount: 1, unit: "days" };
    case "condition":
      return { kind: "opened" };
    case "action":
      return { action: "add_tag", value: "" };
    default:
      return {};
  }
}

export function makeNode(type) {
  const node = { id: newStepId(), type, name: "", config: defaultConfig(type) };
  if (type === "condition") {
    node.yes = [];
    node.no = [];
  }
  return node;
}

/**
 * Inserts a new node at (seqPath, index). A condition takes every step after it into its Yes path;
 * an exit may only end a sequence. Returns { tree, node, movedIntoYes }.
 */
export function insertNode(tree, seqPath, index, type) {
  const node = makeNode(type);
  let movedIntoYes = 0;
  const next = updateSeq(tree, seqPath, (seq) => {
    const before = seq.slice(0, index);
    const after = seq.slice(index);
    if (type === "condition") {
      movedIntoYes = flattenTree(after).length;
      return [...before, { ...node, yes: after }];
    }
    if (type === "exit") return [...before, node];
    return [...before, node, ...after];
  });
  return { tree: next, node, movedIntoYes };
}

/** Removes a step. A condition goes with both of its branches. Returns { tree, removed: [ids] }. */
export function removeNode(tree, id) {
  const hit = findNode(tree, id);
  if (!hit) return { tree, removed: [] };
  const removed = flattenTree([hit.node]).map((n) => n.id);
  const next = updateSeq(tree, hit.seqPath, (seq) => seq.filter((n) => n.id !== id));
  return { tree: next, removed };
}

/** Can this step move up/down inside its sequence? Conditions and exits stay last. */
export function moveOptions(tree, id) {
  const hit = findNode(tree, id);
  if (!hit) return { up: false, down: false };
  const seq = getSeq(tree, hit.seqPath) || [];
  const n = hit.node;
  if (n.type === "condition" || n.type === "exit") return { up: false, down: false };
  const below = seq[hit.index + 1];
  return {
    up: hit.index > 0,
    down: Boolean(below) && below.type !== "condition" && below.type !== "exit",
  };
}

export function moveNode(tree, id, dir) {
  const hit = findNode(tree, id);
  if (!hit) return tree;
  const opts = moveOptions(tree, id);
  if ((dir === "up" && !opts.up) || (dir === "down" && !opts.down)) return tree;
  const j = dir === "up" ? hit.index - 1 : hit.index + 1;
  return updateSeq(tree, hit.seqPath, (seq) => {
    const copy = [...seq];
    [copy[hit.index], copy[j]] = [copy[j], copy[hit.index]];
    return copy;
  });
}

/** Deep copy of a step (new ids) placed right after the original. Conditions are not duplicated. */
export function duplicateNode(tree, id) {
  const hit = findNode(tree, id);
  if (!hit || hit.node.type === "condition" || hit.node.type === "exit") return { tree, node: null };
  const copy = { ...JSON.parse(JSON.stringify(hit.node)), id: newStepId() };
  if (copy.name) copy.name = `${copy.name} (copy)`;
  const next = updateSeq(tree, hit.seqPath, (seq) => [...seq.slice(0, hit.index + 1), copy, ...seq.slice(hit.index + 1)]);
  return { tree: next, node: copy };
}

/** Email steps that come before `id` on its path (nearest first), for "opened the previous email". */
export function emailsBefore(tree, id) {
  const out = [];
  const walk = (seq, trail) => {
    for (let i = 0; i < seq.length; i += 1) {
      const n = seq[i];
      if (n.id === id) {
        out.push(...trail.slice().reverse());
        return true;
      }
      if (n.type === "email") trail = [...trail, n];
      if (n.type === "condition") {
        if (walk(n.yes || [], trail) || walk(n.no || [], trail)) return true;
      }
    }
    return false;
  };
  walk(tree, []);
  return out;
}
