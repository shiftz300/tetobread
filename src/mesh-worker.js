import {buildPickBounds} from "./pick.js";
import {buildCrumb} from "./crumb.js";
import {buildLoaf} from "./model.js";

self.onmessage=({data})=>{
  const mesh=data.kind==="crumb" ? buildCrumb() : buildLoaf(data.stage,data.detail);
  mesh.bounds=buildPickBounds(mesh);
  self.postMessage({...data,mesh},[mesh.vertices.buffer,mesh.indices.buffer,mesh.bounds.buffer]);
};
