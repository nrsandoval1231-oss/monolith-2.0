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
  leader?: boolean;
  sphereRadius?: number;
  radius?: number;
  content: ReactNode;
};

const controls =
  ".explore-intro, .explore-modes, .explore-trail, .explore-tools, .explore-preview, .explore-context";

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
    const focal = labels.find((label) => label.radius);
    const card = page?.querySelector<HTMLElement>(".explore-preview");
    if (focal?.radius && card && size.width >= 800 && size.height > 470) {
      point.fromArray(focal.position).applyMatrix4(camera.matrixWorldInverse);
      const radius =
        (size.height *
          0.5 *
          camera.projectionMatrix.elements[5] *
          focal.radius) /
        Math.max(0.1, -point.z);
      point.applyMatrix4(camera.projectionMatrix);
      const x = ((point.x + 1) * size.width) / 2;
      const y = ((1 - point.y) * size.height) / 2;
      const width = card.offsetWidth;
      const half = card.offsetHeight / 2;
      const gap = radius * 1.09 + 21;
      const leftSide = x + gap + width > size.width - 14;
      const left = leftSide ? x - width - gap : x + gap;
      const top = Math.max(74 + half, Math.min(y, size.height - 70 - half));
      card.style.setProperty(
        "--anchor-x",
        Math.round(Math.min(size.width - width - 14, Math.max(14, left))) +
          "px",
      );
      card.style.setProperty("--anchor-y", Math.round(top) + "px");
      card.dataset.side =
        point.z > 1 || Math.abs(top - y) > 22 || x < 0 || x > size.width
          ? "none"
          : leftSide
            ? "left"
            : "right";
    }
    const elements = [
      ...overlay.querySelectorAll<HTMLElement>("[data-explore-label]"),
    ];
    const byId = new Map(
      elements.map((element) => [element.dataset.exploreLabel, element]),
    );
    const candidates = labels.flatMap((entry) => {
      const element = byId.get(entry.id);
      if (!element) return [];
      point.fromArray(entry.position).applyMatrix4(camera.matrixWorldInverse);
      const radius =
        ((entry.sphereRadius ?? entry.radius ?? 0) *
          size.height *
          camera.projectionMatrix.elements[5]) /
        (2 * Math.max(0.1, -point.z));
      point.applyMatrix4(camera.projectionMatrix);
      if (point.z < -1 || point.z > 1) return [];
      const { width, height } = element.getBoundingClientRect();
      if (entry.id === "focal" && radius < width * 0.45) return [];
      if (entry.leader && radius > 55) return [];
      return [
        {
          id: entry.id,
          centered: entry.centered,
          leader: entry.leader,
          radius,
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
        const anchor = candidates.find(
          (entry) => entry.id === element.dataset.exploreLabel,
        );
        if (anchor?.leader) {
          const start = anchor.x < box.x ? 16 : box.width - 16;
          const dx = anchor.x - box.x - start;
          const dy = anchor.y - box.y - box.height + 4;
          const length = Math.max(0, Math.hypot(dx, dy) - anchor.radius - 1);
          element.style.setProperty(
            "--leader",
            `translateX(${start}px) rotate(${Math.atan2(dy, dx)}rad) scaleX(${length})`,
          );
        }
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
        .map(({ id, content, leader }) => (
          <div
            className={"explore-label" + (leader ? " leader" : "")}
            key={id}
            data-explore-label={id}
          >
            {content}
          </div>
        ))}
    </Html>
  );
}
