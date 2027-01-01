/** The real shipping ExploreScene, drawing the synthetic graph at a given pose. */
import { createRoot } from "react-dom/client";
import ExploreScene, { type CameraPose } from "../../apps/web/src/ExploreScene";
import palette from "../../brand/family-tokens.json";
import { DATASET_SEED } from "./contract";
import { createTopology } from "./dataset";
import { syntheticGraph } from "./graph";

const params = new URLSearchParams(location.search);
const dark = params.get("theme") === "night";
const pose = JSON.parse(params.get("pose")!) as CameraPose;
document.body.style.background = dark ? palette.night : palette.ivory;
const graph = syntheticGraph(
  createTopology(Number(params.get("count")), DATASET_SEED),
);
const nothing = () => {};

createRoot(document.getElementById("root")!).render(
  <ExploreScene
    dark={dark}
    focus={false}
    graph={graph}
    cluster={null}
    selected={params.get("selected")}
    preview={null}
    matches={new Set()}
    searchActive={false}
    recenter={0}
    zoom={0}
    handoffIds={[]}
    cameraPose={{ current: null }}
    restore={pose}
    onContextLoss={nothing}
    onPreview={nothing}
    onOpen={nothing}
    layout={{ pins: new Map(), pose: null }}
    onDrop={nothing}
    reducedMotion
  />,
);
