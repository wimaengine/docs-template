import type { ExampleCollectionEntry } from "../types.ts";

export interface ExampleTreeNode {
  label: string;
  path: string;
  examples: Array<{
    slug: string;
    title: string;
  }>;
  children: ExampleTreeNode[];
}

export function createExampleTree(examples: ExampleCollectionEntry[]): ExampleTreeNode {
  const root: ExampleTreeNode = {
    label: "",
    path: "",
    examples: [],
    children: []
  };

  for (const entry of examples) {
    const segments = entry.id.split("/").filter(Boolean);
    segments.shift();
    segments.pop();
    let node = root;

    for (const segment of segments) {
      let child = node.children.find((candidate) => candidate.label === segment);

      if (!child) {
        const path = node.path ? `${node.path}/${segment}` : segment;
        child = {
          label: segment,
          path,
          examples: [],
          children: []
        };
        node.children.push(child);
      }

      node = child;
    }

    node.examples.push({
      slug: entry.id,
      title: entry.data.title
    });
  }

  function sortTree(nodes: ExampleTreeNode[]) {
    nodes.sort((a, b) => a.label.localeCompare(b.label));

    for (const node of nodes) {
      node.examples.sort((a, b) => a.title.localeCompare(b.title));
      sortTree(node.children);
    }
  }

  sortTree(root.children);
  root.examples.sort((a, b) => a.title.localeCompare(b.title));
  return root;
}
