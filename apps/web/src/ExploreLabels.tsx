import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { Vector3 } from "three";
import { placeExploreLabels, type Box } from "./explore-label-layout";
import type { Point3 } from "./graph-layout";

export type ExploreLabel = {
  id: string;
  position: Point3;
  centered?: boolean;
  content: ReactNode;
};

const controls =
  ".explore-intro, .explore-list-toggle, .explore-tools, .explore-preview, .explore-context";

export function ExploreLabels({ labels }: { labels: ExploreLabel[] }) {
  const { camera, gl, invalidate, size } = useThree();
  const layer = useRef<HTMLDivElement>(null);
  const portal = useMemo(
    () => ({ current: gl.domElement.parentElement! }),
    [gl],
  );
  const point = useMemo(() => new Vector3(), []);

  useEffect(() => {
    const page = gl.domElement.closest(".explore-page");
    if (!page) return;
    const geometry = new ResizeObserver(() => invalidate());
    geometry.observe(gl.domElement);
    page
      .querySelectorAll(controls)
      .forEach((control) => geometry.observe(control));
    const contents = new MutationObserver(() => invalidate());
    contents.observe(page, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    const viewport = window.visualViewport;
    const update = () => invalidate();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    document.fonts.addEventListener("loadingdone", update);
    return () => {
      geometry.disconnect();
      contents.disconnect();
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      document.fonts.removeEventListener("loadingdone", update);
    };
  }, [gl, invalidate]);

  useFrame(() => {
    const overlay = layer.current;
    if (!overlay) return;
    const page = overlay.closest(".explore-page");
    const shell = page?.closest(".shell");
    const canvas = gl.domElement.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewportX = viewport?.offsetLeft ?? 0;
    const viewportY = viewport?.offsetTop ?? 0;
    const x = Math.max(canvas.left, viewportX);
    const y = Math.max(canvas.top, viewportY);
    const visible = {
      x: x - canvas.left,
      y: y - canvas.top,
      width:
        Math.min(
          canvas.right,
          viewportX + (viewport?.width ?? window.innerWidth),
        ) - x,
      height:
        Math.min(
          canvas.bottom,
          viewportY + (viewport?.height ?? window.innerHeight),
        ) - y,
    };
    const blocked: Box[] = [];
    for (const control of [
      ...(page?.querySelectorAll(controls) ?? []),
      ...(shell?.querySelectorAll(".app-header, .mobile-nav") ?? []),
    ]) {
      const box = control.getBoundingClientRect();
      if (box.width && box.height) {
        blocked.push({
          x: box.left - canvas.left,
          y: box.top - canvas.top,
          width: box.width,
          height: box.height,
        });
      }
    }

    camera.updateMatrixWorld();
    const elements = [
      ...overlay.querySelectorAll<HTMLElement>("[data-explore-label]"),
    ];
    const byId = new Map(
      elements.map((element) => [element.dataset.exploreLabel, element]),
    );
    const candidates = labels.flatMap((entry) => {
      const element = byId.get(entry.id);
      if (!element) return [];
      point.fromArray(entry.position).project(camera);
      if (point.z < -1 || point.z > 1) return [];
      const { width, height } = element.getBoundingClientRect();
      return [
        {
          id: entry.id,
          centered: entry.centered,
          x: ((point.x + 1) * size.width) / 2,
          y: ((1 - point.y) * size.height) / 2,
          width,
          height,
        },
      ];
    });
    const placed = placeExploreLabels(visible, blocked, candidates);
    for (const element of elements) {
      const box = placed.get(element.dataset.exploreLabel!);
      const visibility = box ? "visible" : "hidden";
      if (element.style.visibility !== visibility)
        element.style.visibility = visibility;
      if (box) {
        const transform = `translate3d(${box.x}px, ${box.y}px, 0)`;
        if (element.style.transform !== transform)
          element.style.transform = transform;
      }
    }
  });

  return (
    <Html
      portal={portal}
      ref={layer}
      wrapperClass="explore-label-wrapper"
      calculatePosition={() => [0, 0]}
      onOcclude={() => {}}
      zIndexRange={[8, 8]}
    >
      {[...labels]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(({ id, content }) => (
          <div className="explore-label" key={id} data-explore-label={id}>
            {content}
          </div>
        ))}
    </Html>
  );
}
