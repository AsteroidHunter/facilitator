// stands in for node's types in the preload project (tsconfig.preload.json, whose
// typeRoots is this folder's parent): electron's types reference "node", and this is
// what that reference finds there, so no preload sees node's require or its modules.
// a sandboxed preload has none of them. types only
