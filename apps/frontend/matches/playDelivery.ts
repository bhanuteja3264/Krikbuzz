// One clock for the whole delivery. Angles are relative to the parent joint.
// The front foot plants at 39%, the bowling arm releases at 44%.
const poses = [
  // %   x   y   body  front shin back calf   arm wrist lead elbow
  [  0, 18, 94,  14,   -52,   66,  22,  51,   35, -78, -55, -64],
  [  8, 39, 90,  10,     4,   12, -12,  94,   -8, -72,  -2, -84],
  [ 15, 57, 94,  13,    22,   51, -52,  66,  -57, -68,  33, -76],
  [ 22, 76, 90,  12,   -11,   98,   4,  12,   -8, -73, -18, -90],
  [ 30, 95, 78,   0,   -84,  106,  23,  48,   33, -83,-109, -49],
  [ 35,108, 84,  -7,   -64,   38,   9,  25,   67, -25,-150, -15],
  [ 39,117, 96,   2,   -31,    2,  35,   6,  105,  -5,-132, -14],
  [ 44,127, 91,  18,   -16,    0,  47,  18,  180,   0, -17, -70],
  [ 50,140, 90,  40,     2,    6,  46,  69,  259,   0,  26, -37],
  [ 59,155, 94,  44,    20,   11,   2,  96,  341, -15,  51, -33],
  [ 69,171, 96,  26,    37,   37, -32,   8,  366, -47,  22, -60],
  [ 81,184, 90,  14,    13,   44,  -5,   3,  353, -54,   9, -29],
  [100,193, 94,   9,   -29,    6,  15,  10,  348, -15,   2, -18],
]
const joints=['body','front','shin','back','calf','arm','wrist','lead','elbow']
const move=(x:number,y:number)=>`translate(${x}px,${y}px)`
const turn=(a:number)=>`rotate(${a}deg)`

export function playDelivery(root:SVGSVGElement, motion:boolean, once:boolean, elapsed:number) {
  const animations:Animation[]=[]
  function track(name:string,frames:Keyframe[],still=0) {
    const part=root.querySelector<SVGElement>(`[data-part="${name}"]`)!
    const {transform,opacity}=frames[still]
    part.style.transform=String(transform??'')
    part.style.opacity=String(opacity??'')
    if(!motion || !part.animate)return
    animations.push(part.animate(frames,{
      duration:1900, delay:-elapsed, iterations:once?1:Infinity, fill:'both',
    }))
  }
  track('hips',poses.map(([t,x,y])=>({offset:t/100,transform:move(x,y)})),7)
  track('shadow',poses.map(([t,x])=>({offset:t/100,transform:move(x,139)})),7)
  joints.forEach((joint,i)=>track(joint,poses.map(row=>({
    offset:row[0]/100,transform:turn(row[i+3]),
  })),7))
  track('grip',[{offset:0,opacity:1},{offset:.439,opacity:1},{offset:.44,opacity:0},{offset:1,opacity:0}],2)
  // Start at the hand, accelerate down into the pitch, then rebound into off stump.
  track('flight',[
    [0,149,23,9,0],[.439,149,23,9,0],[.44,149,23,9,1],
    [.49,181,32,20,1],[.54,214,51,31,1],[.59,247,78,43,1],
    [.65,286,129,51,1],[.651,287,129,-26,1],[.71,325,111,-20,1],
    [.77,363,100,-11,1],[.86,416,84,-14,1],[.94,472,88,9,1],[1,490,102,13,0],
  ].map(([offset,x,y,a,opacity])=>({offset,opacity,transform:move(x,y)+' '+turn(a)})),4)
  track('spin',[{transform:turn(0)},{transform:turn(1440)}])
  track('impact',[
    {offset:0,opacity:0},{offset:.769,opacity:0,transform:move(363,100)+' scale(.15)'},
    {offset:.79,opacity:1,transform:move(363,100)+' scale(.58)'},
    {offset:.91,opacity:0,transform:move(363,100)+' scale(1.24)'},{offset:1,opacity:0},
  ])
  for(const [x,angle] of [[-12,72],[0,17],[12,3]]) {
    track('stump'+x,[{offset:.77,transform:turn(0)},{offset:.89,transform:turn(angle)},{offset:1,transform:turn(angle*.92)}])
  }
  for(const dir of [-1,1]){
    track('bail'+6*dir,[
      {offset:.77,transform:move(0,0)+' '+turn(0)},
      {offset:.83,transform:move(17*dir,-35)+' '+turn(98*dir)},
      {offset:.89,transform:move(30*dir,-45)+' '+turn(171*dir)},
      {offset:1,transform:move(49*dir,2)+' '+turn(322*dir)},
    ])
  }
  return ()=>animations.forEach(animation=>animation.cancel())
}
