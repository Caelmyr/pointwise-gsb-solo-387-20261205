export const nodes = {
  A:{x:10,y:23,next:['J']}, B:{x:10,y:69,next:['K']},
  J:{x:31,y:28,next:['L','M']}, K:{x:30,y:70,next:['M','C']},
  C:{x:46,y:84,next:['N']}, L:{x:52,y:25,next:['M','G']},
  M:{x:54,y:53,next:['N','G']}, N:{x:71,y:74,next:['S','G']},
  G:{x:86,y:28,terminal:'Nacre'}, S:{x:89,y:74,terminal:'Sable'},
};
export const switches = Object.keys(nodes).filter(id=>nodes[id].next?.length===2);
export const pulses = {
  ivory:{at:'A',release:1,gate:'G',due:8},
  ember:{at:'B',release:1,gate:'S',due:8},
  mint:{at:'A',release:4,gate:'S',due:10},
  coral:{at:'B',release:5,gate:'G',due:10},
};
export const windows={G:[1,2],S:[0,2]};
