// Body-frame commands only. No joint poses, playback data or teacher trajectory.
// Times are simulation seconds. Each experiment begins from the same reset state.
export const scenarios = {
  directions: {name:'Four directions', duration:17, at(t){
    if (t<1 || t>=15) return [0,0,0]
    if (t<4.5) return [.8,0,0]
    if (t<8) return [0,.6,0]
    if (t<11.5) return [-.7,0,0]
    return [0,-.6,0]
  }},
  bends: {name:'S-turns', duration:16, at(t){
    if (t<1 || t>=13) return [0,0,0]
    return [1.35,0,.92*Math.sin(Math.PI*(t-1)/3)]
  }},
  run: {name:'Walk to run', duration:16, at(t){
    return [Math.max(0,Math.min(3,(t-1)*.78,(13-t)*.78)),0,0]
  }}
}
