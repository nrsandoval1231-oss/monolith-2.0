/**
 * Count live buffer, texture and renderbuffer bytes at the WebGL boundary, so
 * every arm is accounted the same way. Excludes the default framebuffer and
 * driver overhead; image sizes are estimated from their dimensions.
 */
export function trackGpuMemory(gl: WebGL2RenderingContext) {
  const buffers = new Map<object, number>();
  const images = new Map<object, number>();
  const bindings: Record<number, number> = {
    [gl.ARRAY_BUFFER]: gl.ARRAY_BUFFER_BINDING,
    [gl.ELEMENT_ARRAY_BUFFER]: gl.ELEMENT_ARRAY_BUFFER_BINDING,
    [gl.UNIFORM_BUFFER]: gl.UNIFORM_BUFFER_BINDING,
    [gl.PIXEL_PACK_BUFFER]: gl.PIXEL_PACK_BUFFER_BINDING,
    [gl.TEXTURE_2D]: gl.TEXTURE_BINDING_2D,
  };
  const texel = (format: number) =>
    format === gl.RGBA32F
      ? 16
      : format === gl.RGBA16F || format === gl.RG32F
        ? 8
        : 4;
  type Call = (...args: any[]) => any;
  const wrap = (name: string, record: (args: any[]) => void) => {
    const context = gl as unknown as Record<string, Call>;
    const original = context[name].bind(gl);
    context[name] = (...args: any[]) => {
      record(args);
      return original(...args);
    };
  };
  const bound = (target: number) =>
    gl.getParameter(bindings[target] ?? gl.TEXTURE_BINDING_2D) as object;
  wrap("bufferData", ([target, data]) =>
    buffers.set(
      bound(target),
      typeof data === "number" ? data : (data?.byteLength ?? 0),
    ),
  );
  wrap("deleteBuffer", ([buffer]) => buffers.delete(buffer));
  wrap("texStorage2D", ([target, levels, format, w, h]) =>
    images.set(bound(target), w * h * texel(format) * (levels > 1 ? 4 / 3 : 1)),
  );
  wrap("texImage2D", (args) => {
    if (args.length >= 9 && args[1] === 0)
      images.set(bound(args[0]), args[3] * args[4] * texel(args[2]));
  });
  wrap("deleteTexture", ([texture]) => images.delete(texture));
  const renderbuffer = (
    samples: number,
    format: number,
    w: number,
    h: number,
  ) =>
    images.set(
      gl.getParameter(gl.RENDERBUFFER_BINDING),
      w * h * texel(format) * Math.max(1, samples),
    );
  wrap("renderbufferStorage", ([, format, w, h]) =>
    renderbuffer(1, format, w, h),
  );
  wrap("renderbufferStorageMultisample", ([, samples, format, w, h]) =>
    renderbuffer(samples, format, w, h),
  );
  wrap("deleteRenderbuffer", ([buffer]) => images.delete(buffer));
  const sum = (map: Map<object, number>) =>
    Math.round([...map.values()].reduce((a, b) => a + b, 0));
  return () => ({ bufferBytes: sum(buffers), textureBytes: sum(images) });
}
