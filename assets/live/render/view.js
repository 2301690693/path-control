import * as T from './three.module.min.js';

async function load(name) {
  const response = await fetch(new URL(name, import.meta.url));
  if (!response.ok) throw new Error('Failed to load robot asset ' + name);
  return name.endsWith('.json') ? response.json() : response.arrayBuffer();
}

// A single indexed mesh for all 30 links. Each vertex belongs to exactly one
// rigid body. The joint list is in native MuJoCo order, independent of actuator IDs.
function robotGeometry(links, data) {
  const size = links.reduce((n, l) => n + l.vertices, 0);
  const xyz = new Float32Array(size * 3);
  const linkId = new Uint8Array(size);
  const rgb = new Uint8Array(size * 3);
  const colors = [[31, 38, 49], [227, 231, 240], [159, 171, 186]];
  const faces = new Uint16Array(links.reduce((n, l) => n + 3 * l.triangles, 0));
  let byte = 0, vertex = 0, index = 0;
  links.forEach((link, id) => {
    const packed = new Int16Array(data, byte, link.vertices * 4);
    byte += packed.byteLength;
    for (let i = 0; i < link.vertices; i++) {
      for (let j = 0; j < 3; j++) xyz[3*(vertex+i)+j] = packed[4*i+j] / 32000;
      rgb.set(colors[packed[4*i+3]], 3*(vertex+i));
      linkId[vertex+i] = id;
    }
    const local = new Uint16Array(data, byte, link.triangles * 3);
    byte += local.byteLength;
    for (const triangleIndex of local) faces[index++] = vertex + triangleIndex;
    vertex += link.vertices;
  });
  if (byte !== data.byteLength || size > 65535) throw new Error('Invalid robot mesh');
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(xyz, 3));
  geometry.setAttribute('linkId', new T.BufferAttribute(linkId, 1));
  geometry.setAttribute('paint', new T.BufferAttribute(rgb, 3, true));
  geometry.setIndex(new T.BufferAttribute(faces, 1));
  geometry.computeVertexNormals();
  return geometry;
}

function kinematics(links) {
  const matrices = links.map(() => new T.Matrix4());
  const chain = links.map(link => ({
    ...link, offset: new T.Vector3(...link.offset), axis: new T.Vector3(...link.axis),
    rest: new T.Quaternion(...link.rotation)
  }));
  const feet = ['left', 'right'].map(side => matrices[links.findIndex(l => l.joint === side + '_ankle_roll_joint')]);
  const unit = new T.Vector3(1, 1, 1);
  const root = new T.Vector3();
  const joint = new T.Quaternion();
  function update(q, originX, originY) {
    root.set(q[0]-originX, q[1]-originY, q[2]);
    joint.set(q[4], q[5], q[6], q[3]).normalize();
    matrices[0].compose(root, joint, unit);
    for (let i = 1; i < chain.length; i++) {
      const link = chain[i];
      joint.setFromAxisAngle(link.axis, q[link.qpos]).premultiply(link.rest);
      matrices[i].compose(link.offset, joint, unit).premultiply(matrices[link.parent]);
    }
  }
  return {matrices, feet, update};
}

// Project the directional shadow into a small texture that follows the robot.
// R holds the caster height and A holds coverage. The grid stays in world space.
const projector = `
  const vec3 sun = vec3(.81, -.19, 1.);
  vec2 projectLight(vec3 p) {
    return (p.xy - p.z * sun.xy + sun.xy * .85) * .25 + .5;
  }
`;

function makeStage(renderer, scene, links, data, compact) {
  const rig = kinematics(links);
  const geometry = robotGeometry(links, data);
  const mapSize = compact ? 384 : 768;
  const shadow = new T.WebGLRenderTarget(mapSize, mapSize, {generateMipmaps:false});
  const shaderHead = `
    attribute float linkId;
    uniform mat4 body[${links.length}];
    ${projector}
  `;
  const body = {value:rig.matrices};
  const shade = {value:shadow.texture};
  const lightScene = new T.Scene();
  const caster = new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms:{body},
    vertexShader:shaderHead + `
      varying float depth;
      void main() {
        vec3 p = (body[int(linkId)] * vec4(position,1.)).xyz;
        depth = clamp(p.z / 2.5, .0, 1.);
        gl_Position = vec4(projectLight(p)*2.-1., 1.-2.*depth, 1.);
      }
    `,
    fragmentShader:`
      varying float depth;
      void main() { gl_FragColor=vec4(depth,0.,0.,1.); }
    `
  }));
  caster.frustumCulled = false;
  lightScene.add(caster);

  const robot = new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms:{body, shade},
    vertexShader:shaderHead + `
      attribute vec3 paint;
      varying vec3 point, surface, color;
      void main() {
        mat4 transform = body[int(linkId)];
        point = (transform * vec4(position,1.)).xyz;
        surface = mat3(transform) * normal;
        color = paint;
        gl_Position = projectionMatrix * viewMatrix * vec4(point,1.);
      }
    `,
    fragmentShader:projector + `
      uniform sampler2D shade;
      varying vec3 point, surface, color;
      void main() {
        vec3 n = normalize(surface);
        vec3 eye = normalize(cameraPosition - point);
        vec3 key = normalize(sun);
        vec3 rim = normalize(vec3(-.8,.65,1.));
        float h = texture2D(shade, projectLight(point)).r * 2.5;
        float lit = 1. - .76*smoothstep(.016,.047,h-point.z);
        float primary = max(dot(n,key),0.) * lit;
        float fill = max(dot(n,rim),0.);
        float spec = pow(max(dot(n,normalize(key+eye)),0.),52.) * lit;
        float side = pow(max(dot(n,normalize(rim+eye)),0.),24.);
        float edge = pow(1. - clamp(dot(eye,n),0.,1.),3.);
        vec3 light = vec3(.40,.46,.56) + .13*n.z
          + primary * vec3(.68,.65,.59) + fill * vec3(.26,.35,.51);
        vec3 rgb = color*color * light + spec*.42 + side*vec3(.12,.26,.43)
          + edge * vec3(.032,.076,.115);
        gl_FragColor = vec4(sqrt(max(rgb,vec3(.0))),1.);
      }
    `
  }));
  robot.frustumCulled = false;
  scene.add(robot);

  const gridOffset = new T.Vector2();
  const contacts = rig.feet.map(() => new T.Vector3());
  const floor = new T.Mesh(new T.PlaneGeometry(150,150), new T.ShaderMaterial({
    uniforms:{
      shade, gridOffset:{value:gridOffset}, contacts:{value:contacts},
      softness:{value:1.3/mapSize}
    },
    vertexShader:`
      varying vec2 ground;
      void main() {
        ground=position.xy;
        gl_Position = projectionMatrix * viewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader:projector + `
      varying vec2 ground;
      uniform vec2 gridOffset;
      uniform vec3 contacts[2];
      uniform sampler2D shade;
      uniform float softness;
      void main() {
        vec2 grid = ground + gridOffset;
        vec2 widths = max(fwidth(grid),vec2(.0001));
        vec2 dist = abs(fract(grid + .5) - .5) / widths;
        float line = 1. - smoothstep(.0,1.15,min(dist.x,dist.y));
        float tile = mod(floor(grid.x)+floor(grid.y),2.);
        float fade = 1. - smoothstep(.025,.15,max(widths.x,widths.y));
        vec3 rgb = vec3(.143,.20,.265) + (.042*tile + .064*line)*fade;
        vec2 uv = projectLight(vec3(ground,0.));
        if (min(uv.x,uv.y) > 0. && max(uv.x,uv.y)<1.) {
          vec2 delta = vec2(softness,0.);
          float cover = texture2D(shade,uv+delta).a + texture2D(shade,uv-delta).a
                      + texture2D(shade,uv+delta.yx).a + texture2D(shade,uv-delta.yx).a;
          rgb *= 1. - .095*cover;
        }
        for (int j=0; j<2; j++) {
          vec2 v = ground-contacts[j].xy;
          rgb *= 1.-contacts[j].z*max(0.,1.-30.*dot(v,v));
        }
        float fog = exp(-.0045*dot(ground,ground));
        gl_FragColor=vec4(mix(vec3(.063,.11,.176),rgb,fog),1.);
      }
    `
  }));
  // Draw the opaque floor last to avoid shading pixels hidden by the body.
  floor.renderOrder = 2;
  scene.add(floor);
  scene.background = new T.Color(0x101c2d);

  function pose(q, x, y) {
    rig.update(q,x,y);
    gridOffset.set(x%2,y%2);
    for (let i = 0; i < contacts.length; i++) {
      const c = contacts[i].set(.03,0,-.07).applyMatrix4(rig.feet[i]);
      c.z = .56 * Math.exp(-12*Math.max(0,c.z));
    }
  }
  function cast(camera) {
    renderer.setRenderTarget(shadow);
    renderer.setClearColor(0,0);
    renderer.render(lightScene,camera);
    renderer.setRenderTarget(null);
  }
  function dispose() {
    caster.material.dispose();
    shadow.dispose();
  }
  return {pose, cast, dispose};
}

// A strip in metric units keeps the path legible without relying on GL line width.
function ribbon(scene, color, count, width, height) {
  const position = new T.BufferAttribute(new Float32Array(6*count),3);
  position.setUsage(T.DynamicDrawUsage);
  const indices = [];
  for (let k=0; k<2*(count-1); k+=2) indices.push(k,k+1,k+2,k+1,k+3,k+2);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',position);
  geometry.setIndex(indices);
  const line = new T.Mesh(geometry, new T.MeshBasicMaterial({color,side:T.DoubleSide}));
  line.frustumCulled = false;
  line.visible = false;
  scene.add(line);
  function update(points,n,ox,oy) {
    for (let i=0; i<n; i++) {
      const k=2*i, a=Math.max(0,k-2), b=Math.min(2*n-2,k+2);
      const dx=points[b]-points[a], dy=points[b+1]-points[a+1];
      const w=.5*width/Math.max(.00001,Math.sqrt(dx*dx+dy*dy));
      const x=points[k]-ox, y=points[k+1]-oy;
      position.setXYZ(k,  x-w*dy,y+w*dx,height);
      position.setXYZ(k+1,x+w*dy,y-w*dx,height);
    }
    position.needsUpdate = true;
    geometry.setDrawRange(0, Math.max(0,6*(n-1)));
  }
  return {line,update};
}

export async function createScene(container) {
  const [links, data] = await Promise.all([load('links.json'), load('links.bin')]);
  const canvas = document.createElement('canvas');
  const compact = matchMedia('(pointer: coarse)').matches || navigator.hardwareConcurrency <= 4;
  const renderer = new T.WebGLRenderer({canvas, alpha:false, antialias:true, powerPreference:'low-power'});
  canvas.style.cssText='width:100%;height:100%;display:block';
  container.appendChild(canvas);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(36,16/9,.035,100);
  camera.up.set(0,0,1);
  const stage = makeStage(renderer,scene,links,data,compact);
  const path = ribbon(scene,0x4eeada,61,.028,.013);
  const trail = ribbon(scene,0xffad55,320,.022,.007);
  const history = new Float64Array(640);
  let azimuth=-.84, elevation=.245, distance=3.91;
  let showPath=true, showTrail=true, disposed=false, ready=false;
  let count=0, pathCount=0, time=-Infinity, x=0, y=0;

  function render() {
    if (disposed || !ready) return;
    const radius=distance*Math.cos(elevation);
    camera.position.set(radius*Math.cos(azimuth),radius*Math.sin(azimuth),.92+distance*Math.sin(elevation));
    camera.lookAt(0,0,.92);
    path.line.visible=showPath && pathCount>1;
    trail.line.visible=showTrail && count>1;
    renderer.render(scene,camera);
  }

  function draw(frame) {
    if (disposed) return;
    const q=frame.qpos;
    const dt=frame.time-time;
    if (dt<0 || !ready) count=0;
    const follow=dt>=0 && dt<.4 ? 1-Math.exp(-14*dt) : 1;
    x+=(q[0]-x)*follow;
    y+=(q[1]-y)*follow;
    time=frame.time;
    stage.pose(q,x,y);
    if (count===0 || Math.hypot(history[2*count-2]-q[0],history[2*count-1]-q[1])>.012) {
      if (count===320) { history.copyWithin(0,2); count--; }
      history[count*2]=q[0]; history[count*2+1]=q[1];
      count++;
    }
    pathCount = Math.min(61, (frame.path?.length || 0)>>1);
    if (pathCount) path.update(frame.path,pathCount,x,y);
    trail.update(history,count,x,y);
    stage.cast(camera);
    ready=true;
    render();
  }

  function control(msg) {
    if (disposed) return;
    if (msg.key==='r') {
      count=pathCount=0; time=-Infinity;
      azimuth=-.84; elevation=.245; distance=3.91;
    }
    if (typeof msg.path==='boolean') showPath=msg.path;
    if (typeof msg.trail==='boolean') showTrail=msg.trail;
    if (msg.view==='orbit') {
      azimuth+=(msg.dx||0)*T.MathUtils.degToRad(.35);
      elevation=T.MathUtils.clamp(elevation-(msg.dy||0)*T.MathUtils.degToRad(.35),.05,1.53);
    }
    if (msg.view==='zoom') distance=T.MathUtils.clamp(distance*Math.exp(.001*(msg.dy||0)),1.5,12);
    render();
  }

  function resize() {
    if (disposed) return;
    const w=container.clientWidth || 960, h=container.clientHeight || 540;
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    const pixelBudget = compact ? 640000 : 1450000;
    const scale = Math.min(devicePixelRatio || 1, 2, Math.sqrt(pixelBudget/(w*h)));
    renderer.setSize(Math.round(w*scale),Math.round(h*scale),false);
    render();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  function dispose() {
    if (disposed) return;
    disposed=true;
    observer.disconnect();
    stage.dispose();
    scene.traverse(obj=>{
      obj.geometry?.dispose();
      obj.material?.dispose();
    });
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }
  return {draw,control,dispose};
}
