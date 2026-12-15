/** Only the most recently opened connected popover owns its dismissal.
 * A unique lease prevents a stale cleanup from removing a new claim. */
export function createPopoverOwnership<T>() {
  const entries:{value:T}[]=[];
  return {
    claim(value:T){const lease={value};entries.push(lease);return ()=>{const i=entries.indexOf(lease);if(i>=0)entries.splice(i,1);};},
    top(){return entries[entries.length-1]?.value;},
    isTop(value:T){return entries[entries.length-1]?.value===value;},
    values(){return entries.map(entry=>entry.value);},
  };
}
type Layer={panel:HTMLElement;anchor:HTMLElement|null};
export const popoverOwnership=createPopoverOwnership<Layer>();
/** Follow anchor ownership through nested portal panels, not arbitrary open menus. */
export function popoverBelongsTo(dialog:HTMLElement):boolean{
  const layers=popoverOwnership.values();
  let anchor=layers[layers.length-1]?.anchor??null;
  const visited=new Set<HTMLElement>();
  while(anchor&&!visited.has(anchor)){
    if(dialog.contains(anchor))return true;
    visited.add(anchor);
    anchor=layers.find(layer=>layer.panel.contains(anchor!))?.anchor??null;
  }
  return false;
}
