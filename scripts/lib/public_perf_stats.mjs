import assert from 'node:assert/strict';

/** Summarize exactly three distinct samples per page/profile. Not field CWV. */
export function summarizePublicLab(samples, devices, pages) {
  const stats=values=>{
    assert.equal(values.length,3,'Expected three lab samples');
    assert.ok(values.every(value=>Number.isFinite(value)&&value>=0),'Invalid lab metric');
    const sorted=[...values].sort((a,b)=>a-b);
    return {min:sorted[0],median:sorted[1],max:sorted[2]};
  };
  assert.equal(samples.length,devices.length*pages.length*3,'Incomplete or duplicate lab samples');
  return devices.flatMap(device=>pages.map(path=>{
    const rows=samples.filter(sample=>sample.device===device&&sample.path===path);
    assert.deepEqual(rows.map(row=>row.run).sort((a,b)=>a-b),[0,1,2],'Expected three distinct runs');
    return {device,path,sampleCount:rows.length,lcpMs:stats(rows.map(s=>s.lcpMs)),
      fcpMs:stats(rows.map(s=>s.fcpMs)),cls:stats(rows.map(s=>s.cls))};
  }));
}
