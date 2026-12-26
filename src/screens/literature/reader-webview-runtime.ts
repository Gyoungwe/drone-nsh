/**
 * WebView-side Zotero annotation overlay, selection rect capture,
 * area drag-select, note pin placement, and v1 text-fallback runtime.
 */
export function buildReaderAnnotationsRuntimeScript(): string {
  return `
var annsByPage={};
var activeTool="select";
var dragState=null;
function normText(s){return String(s||"").toLowerCase().replace(/[^a-z0-9\\u4e00-\\u9fff]+/g,"");}
function mergeRects(list){
  if(!list||list.length<=1)return list||[];
  list.sort(function(a,b){return (a.y-b.y)||(a.x-b.x);});
  var lines=[];
  for(var i=0;i<list.length;i++){
    var c=list[i],last=lines[lines.length-1];
    if(last&&Math.abs(c.y-last.yRef)<0.006){last.items.push(c);}
    else{lines.push({yRef:c.y,items:[c]});}
  }
  var out=[];
  for(var li=0;li<lines.length;li++){
    var items=lines[li].items;
    items.sort(function(a,b){return (a.x-b.x)||(a.y-b.y);});
    for(var j=0;j<items.length;j++){
      var r=items[j],p=out[out.length-1];
      if(p&&Math.abs(p.y-r.y)<0.006&&(r.x-(p.x+p.w))<0.008){
        var nx=Math.min(p.x,r.x),ny=Math.min(p.y,r.y);
        var nr=Math.max(p.x+p.w,r.x+r.w),nb=Math.max(p.y+p.h,r.y+r.h);
        p.x=nx;p.y=ny;p.w=nr-nx;p.h=nb-ny;
      }else{out.push({x:r.x,y:r.y,w:r.w,h:r.h});}
    }
  }
  return out.slice(0,64);
}
function findV1Rects(frame,quote){
  var target=normText(quote);
  if(!target||target.length<2)return [];
  var spans=Array.from(frame.querySelectorAll(".drone-page-content span"));
  if(!spans.length)return [];
  var fr=frame.getBoundingClientRect();
  if(!fr.width||!fr.height)return [];
  var buf="",map=[];
  for(var i=0;i<spans.length;i++){
    var t=normText(spans[i].textContent);
    if(!t)continue;
    map.push({start:buf.length,end:buf.length+t.length,el:spans[i]});
    buf+=t;
  }
  var idx=buf.indexOf(target.slice(0,Math.min(target.length,80)));
  if(idx<0)return [];
  var end=idx+Math.min(target.length,80);
  var rects=[];
  for(var j=0;j<map.length;j++){
    if(map[j].end>idx&&map[j].start<end){
      var r=map[j].el.getBoundingClientRect();
      if(r.width>1&&r.height>1){
        rects.push({x:Math.max(0,(r.left-fr.left)/fr.width),y:Math.max(0,(r.top-fr.top)/fr.height),w:Math.min(1,r.width/fr.width),h:Math.min(1,r.height/fr.height)});
      }
    }
  }
  return mergeRects(rects);
}
function renderPageAnnotations(pageNum){
  var sec=document.getElementById("page-"+pageNum);
  if(!sec)return;
  var frame=sec.querySelector(".drone-page-frame");
  var layer=sec.querySelector(".drone-ann-layer");
  if(!frame||!layer)return;
  while(layer.firstChild)layer.removeChild(layer.firstChild);
  var list=annsByPage[pageNum]||[];
  for(var i=0;i<list.length;i++){
    var ann=list[i];
    var rects=ann.rects&&ann.rects.length?ann.rects:(ann.kind==="highlight"||ann.kind==="underline"?findV1Rects(frame,ann.quote):[]);
    if(ann.kind==="note"&&rects.length){
      var pin=document.createElement("button");
      pin.className="drone-ann-pin";pin.type="button";
      pin.dataset.annId=ann.id;pin.dataset.page=String(pageNum);
      pin.title=ann.comment||ann.quote||"Note";
      pin.style.left=(rects[0].x*100)+"%";pin.style.top=(rects[0].y*100)+"%";
      pin.style.background=ann.dot;
      layer.appendChild(pin);continue;
    }
    if(ann.kind==="area"&&rects.length){
      var ar=rects[0],box=document.createElement("div");
      box.className="drone-ann-area";box.dataset.annId=ann.id;box.dataset.page=String(pageNum);
      box.title=ann.comment||"";
      box.style.left=(ar.x*100)+"%";box.style.top=(ar.y*100)+"%";
      box.style.width=(ar.w*100)+"%";box.style.height=(ar.h*100)+"%";
      box.style.borderColor=ann.border;box.style.background=ann.softBg;
      if(ann.comment){var b=document.createElement("span");b.className="drone-ann-badge";b.style.background=ann.dot;box.appendChild(b);}
      layer.appendChild(box);continue;
    }
    for(var rIdx=0;rIdx<rects.length;rIdx++){
      var rc=rects[rIdx],el=document.createElement("div");
      el.className=ann.kind==="underline"?"drone-ann-ul":"drone-ann-hl";
      el.dataset.annId=ann.id;el.dataset.page=String(pageNum);
      el.title=ann.comment||ann.quote||"";
      el.style.left=(rc.x*100)+"%";el.style.top=(rc.y*100)+"%";
      el.style.width=(rc.w*100)+"%";el.style.height=(rc.h*100)+"%";
      if(ann.kind==="underline"){el.style.borderBottomColor=ann.underline;}
      else{el.style.background=ann.fill;}
      if(rIdx===0&&ann.comment){var nb=document.createElement("span");nb.className="drone-ann-badge";nb.style.background=ann.dot;el.appendChild(nb);}
      layer.appendChild(el);
    }
  }
}
function pulseAnnotation(annId,reduceMotion){
  if(!annId)return;
  var els=Array.from(document.querySelectorAll("[data-ann-id]")).filter(function(el){return el.dataset.annId===annId;});
  if(!els.length)return;
  if(els[0].scrollIntoView)els[0].scrollIntoView({behavior:reduceMotion?"instant":"smooth",block:"center"});
  els.forEach(function(el){
    el.classList.remove("drone-ann-pulse");
    if(!reduceMotion){void el.offsetWidth;el.classList.add("drone-ann-pulse");setTimeout(function(){el.classList.remove("drone-ann-pulse");},1250);}
  });
}
document.addEventListener("click",function(e){
  var hit=e.target&&e.target.closest?e.target.closest("[data-ann-id]"):null;
  if(hit){
    e.stopPropagation();
    post({type:"annotation_click",id:hit.dataset.annId,page:Number(hit.dataset.page||1),anchor:{clientX:e.clientX,clientY:e.clientY}});
    return;
  }
  if(activeTool==="note"){
    var frame=e.target&&e.target.closest?e.target.closest(".drone-page-frame"):null;
    if(!frame)return;
    var fr=frame.getBoundingClientRect();
    if(!fr.width||!fr.height)return;
    var p=Number(frame.dataset.page||1);
    post({type:"pin_ready",page:p,rects:[{x:Math.max(0,Math.min(1,(e.clientX-fr.left)/fr.width)),y:Math.max(0,Math.min(1,(e.clientY-fr.top)/fr.height)),w:0,h:0}],anchor:{clientX:e.clientX,clientY:e.clientY}});
  }
});
document.addEventListener("mousedown",function(e){
  if(e.button!==0||(activeTool!=="area"&&!e.altKey))return;
  var frame=e.target&&e.target.closest?e.target.closest(".drone-page-frame"):null;
  if(!frame)return;
  e.preventDefault();
  var fr=frame.getBoundingClientRect(),box=document.createElement("div");
  box.className="drone-area-draft";frame.appendChild(box);
  dragState={frame:frame,fr:fr,page:Number(frame.dataset.page||1),sx:e.clientX,sy:e.clientY,box:box};
});
document.addEventListener("mousemove",function(e){
  if(!dragState)return;
  var x1=Math.max(dragState.fr.left,Math.min(dragState.sx,e.clientX)),y1=Math.max(dragState.fr.top,Math.min(dragState.sy,e.clientY));
  var x2=Math.min(dragState.fr.right,Math.max(dragState.sx,e.clientX)),y2=Math.min(dragState.fr.bottom,Math.max(dragState.sy,e.clientY));
  dragState.box.style.left=(x1-dragState.fr.left)+"px";dragState.box.style.top=(y1-dragState.fr.top)+"px";
  dragState.box.style.width=Math.max(0,x2-x1)+"px";dragState.box.style.height=Math.max(0,y2-y1)+"px";
});
document.addEventListener("mouseup",function(e){
  if(dragState){
    var st=dragState;dragState=null;
    if(st.box.parentNode)st.box.parentNode.removeChild(st.box);
    var x1=Math.max(st.fr.left,Math.min(st.sx,e.clientX)),y1=Math.max(st.fr.top,Math.min(st.sy,e.clientY));
    var x2=Math.min(st.fr.right,Math.max(st.sx,e.clientX)),y2=Math.min(st.fr.bottom,Math.max(st.sy,e.clientY));
    if(x2-x1>8&&y2-y1>8&&st.fr.width>0&&st.fr.height>0){
      post({type:"area_ready",page:st.page,rects:[{x:(x1-st.fr.left)/st.fr.width,y:(y1-st.fr.top)/st.fr.height,w:(x2-x1)/st.fr.width,h:(y2-y1)/st.fr.height}],anchor:{clientX:e.clientX,clientY:e.clientY}});
    }
    return;
  }
  if(activeTool!=="select")return;
  var sel=window.getSelection?window.getSelection():null;
  if(!sel||sel.rangeCount===0||sel.isCollapsed)return;
  var range=sel.getRangeAt(0),quote=extractSpacedSelection();
  if(!quote)return;
  var anc=range.commonAncestorContainer,el=anc.nodeType===1?anc:anc.parentElement;
  var frame=el&&el.closest?el.closest(".drone-page-frame"):null;
  if(!frame){
    var rectsAll=Array.from(range.getClientRects());
    if(rectsAll.length){var pt=document.elementFromPoint(rectsAll[0].left+1,rectsAll[0].top+1);frame=pt&&pt.closest?pt.closest(".drone-page-frame"):null;}
  }
  var pageNum=frame?Number(frame.dataset.page||1):lastReported,normRects=[];
  if(frame){
    var fr=frame.getBoundingClientRect();
    if(fr.width>0&&fr.height>0){
      var crs=Array.from(range.getClientRects());
      for(var k=0;k<crs.length;k++){
        var cr=crs[k];
        if(cr.width<1||cr.height<1||cr.bottom<fr.top||cr.top>fr.bottom)continue;
        normRects.push({x:Math.max(0,(cr.left-fr.left)/fr.width),y:Math.max(0,(cr.top-fr.top)/fr.height),w:Math.min(1,cr.width/fr.width),h:Math.min(1,cr.height/fr.height)});
      }
    }
  }
  post({type:"selection_ready",page:pageNum,quote:quote.slice(0,4000),rects:mergeRects(normRects),anchor:{clientX:e.clientX,clientY:e.clientY}});
});`;
}
