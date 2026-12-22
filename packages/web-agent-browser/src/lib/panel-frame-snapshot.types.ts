// The shape panel-frame-snapshot.ts builds from Page.getFrameTree, and the one
// it reads from DOMSnapshot.captureSnapshot. wa/types-in-types-file requires
// them live here, not in the implementation file.

export interface FrameNode {
  id: string;
  url: string;
  children: FrameNode[];
}

/** The parts of a DOMSnapshot.captureSnapshot reply that are read. */
export interface StyleSnapshot {
  documents: {
    nodes: { parentIndex: number[]; backendNodeId: number[] };
    /** `styles[i]` belongs to node `nodeIndex[i]`. It holds indexes into
     *  `strings`, in the order of the requested computedStyles. */
    layout: { nodeIndex: number[]; styles: number[][] };
  }[];
  strings: string[];
}
