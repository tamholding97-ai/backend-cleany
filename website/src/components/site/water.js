"use client";

import { useEffect, useRef } from "react";

// The living water surface under the whole site (the design's WebGL ripple over /img/ripple.webp). Reduced motion, a
// data saver, a weak device or no WebGL: the still picture, drifting slowly (CSS).

const VS = "attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}";
const FS = `precision mediump float;varying vec2 v;uniform sampler2D u_t;uniform vec2 u_res,u_img;uniform float u_time,u_scroll;uniform vec3 u_m;
vec2 mir(vec2 p){return 1.-abs(mod(p,2.)-1.);}
void main(){
  float sr=u_res.x/u_res.y, ir=u_img.x/u_img.y;
  vec2 s = sr>ir ? vec2(1., ir/sr) : vec2(sr/ir, 1.);
  vec2 p=(v-.5)*s*(1.-.08*u_scroll)+.5;
  p.y-=u_scroll*.42;
  float t=u_time;
  vec2 w=vec2(sin(p.y*7.+t*.9)+.6*sin((p.x+p.y)*11.-t*1.3), cos(p.x*6.-t*.7)+.6*cos((p.x-p.y)*9.+t*1.1));
  vec2 d=w*.0058;
  vec2 m=v-u_m.xy; m.x*=sr; float r=length(m);
  d+=(m/(r+.001))*sin(r*38.-t*5.)*exp(-r*5.5)*.012*u_m.z;
  vec3 c=texture2D(u_t,mir(p+d)).rgb;
  float k=sin(p.x*10.+p.y*6.+t*.8+w.x)*sin(p.y*9.-p.x*4.-t*.6+w.y);
  c+=pow(max(k,0.),5.)*.075;
  gl_FragColor=vec4(c,1.);
}`;

export function Water() {
  const bgRef = useRef(null);
  const cvRef = useRef(null);
  useEffect(() => {
    const bg = bgRef.current;
    const cv = cvRef.current;
    const still = () => bg.classList.add("still");
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lowPower = navigator.connection?.saveData || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
    if (reduce || lowPower) return still();
    let gl = null;
    try {
      gl = cv.getContext("webgl", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "low-power" });
    } catch {
      gl = null;
    }
    if (!gl) return still();
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("shader");
      return s;
    };
    let prg;
    try {
      prg = gl.createProgram();
      gl.attachShader(prg, sh(gl.VERTEX_SHADER, VS));
      gl.attachShader(prg, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prg);
      if (!gl.getProgramParameter(prg, gl.LINK_STATUS)) throw new Error("link");
    } catch {
      return still();
    }
    gl.useProgram(prg);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prg, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (n) => gl.getUniformLocation(prg, n);
    const uRes = U("u_res"),
      uImg = U("u_img"),
      uTime = U("u_time"),
      uScroll = U("u_scroll"),
      uM = U("u_m");
    let alive = true,
      lost = false,
      last = 0,
      sc = 0,
      drawn = false;
    const mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, a: 0 };
    const size = () => {
      const k = Math.min(0.42, 720 / Math.max(innerWidth, innerHeight));
      cv.width = Math.max(2, Math.round(innerWidth * k));
      cv.height = Math.max(2, Math.round(innerHeight * k));
      gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform2f(uRes, cv.width, cv.height);
    };
    const onMove = (e) => {
      mouse.tx = e.clientX / innerWidth;
      mouse.ty = 1 - e.clientY / innerHeight;
      mouse.a = Math.min(1, mouse.a + 0.08);
    };
    const loop = (now) => {
      if (!alive || lost) return;
      requestAnimationFrame(loop);
      if (now - last < 33) return;
      if (drawn && scrollY > innerHeight * 1.6) return;
      last = now;
      const max = document.documentElement.scrollHeight - innerHeight;
      sc += ((max > 0 ? scrollY / max : 0) - sc) * 0.08;
      mouse.x += (mouse.tx - mouse.x) * 0.12;
      mouse.y += (mouse.ty - mouse.y) * 0.12;
      mouse.a *= 0.965;
      gl.uniform1f(uTime, (now / 1000) * 0.55);
      gl.uniform1f(uScroll, sc);
      gl.uniform3f(uM, mouse.x, mouse.y, mouse.a);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      drawn = true;
    };
    const img = new Image();
    img.onload = () => {
      if (!alive) return;
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((p) => gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.uniform2f(uImg, img.width, img.height);
      size();
      requestAnimationFrame(loop);
      setTimeout(() => cv.classList.add("on"), 60);
    };
    img.onerror = still;
    img.src = "/img/ripple.webp";
    const onLost = (e) => {
      e.preventDefault();
      lost = true;
      cv.classList.remove("on");
      still();
    };
    addEventListener("resize", size, { passive: true });
    if (matchMedia("(pointer:fine)").matches) addEventListener("pointermove", onMove, { passive: true });
    cv.addEventListener("webglcontextlost", onLost);
    return () => {
      alive = false;
      removeEventListener("resize", size);
      removeEventListener("pointermove", onMove);
      cv.removeEventListener("webglcontextlost", onLost);
    };
  }, []);
  return (
    <div className="bg" ref={bgRef} aria-hidden="true">
      <div className="bg-img" />
      <canvas className="water" ref={cvRef} />
    </div>
  );
}
