/** Domain adapters for provider statuses. Preserve explicit labels, not a second palette. */
import React from 'react';
import FoundationStatusBadge, {type StatusTone} from '../ui/StatusBadge';

const normalized = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim().toUpperCase() : 'UNKNOWN';
const owns = (map: object,key:string) => Object.prototype.hasOwnProperty.call(map,key);
const toneFor = (map: Record<string,StatusTone>, key:string):StatusTone => owns(map,key) ? map[key] : 'neutral';
const lifecycle:Record<string,StatusTone> = {
  APPROVED:'success',PUBLISHED:'success',ACTIVE:'success',PENDING:'pending',IN_REVIEW:'pending',
  DRAFT:'neutral',REJECTED:'failed',DISABLED:'neutral',BLOCKED:'failed',DEPRECATED:'neutral',PAUSED:'pending',
};
const quality:Record<string,StatusTone> = {GREEN:'success',HIGH:'success',YELLOW:'pending',MEDIUM:'pending',RED:'failed',LOW:'failed'};
const healthTones:Record<string,StatusTone> = {AVAILABLE:'success',LIMITED:'pending',BLOCKED:'failed'};
const riskTones:Record<string,StatusTone> = {LOW:'success',MEDIUM:'pending',HIGH:'failed',CRITICAL:'critical'};

export const StatusBadge:React.FC<{status?:string}> = ({status}) => {
  const value = normalized(status);
  return <FoundationStatusBadge tone={toneFor(lifecycle,value)}>{value}</FoundationStatusBadge>;
};
export const QualityBadge:React.FC<{score?:string}> = ({score}) => {
  const value = normalized(score);
  return <FoundationStatusBadge tone={toneFor(quality,value)}>Quality: {value}</FoundationStatusBadge>;
};
export const HealthStatusBadge:React.FC<{health?:string}> = ({health}) => {
  const value = normalized(health);
  return <FoundationStatusBadge tone={toneFor(healthTones,value)}>Health: {value}</FoundationStatusBadge>;
};
export const RiskBadge:React.FC<{level?:string}> = ({level}) => {
  const value = normalized(level);
  return <FoundationStatusBadge tone={toneFor(riskTones,value)}>{owns(riskTones,value) ? value : 'UNKNOWN'} risk</FoundationStatusBadge>;
};
export const FeatureFlagBadge:React.FC<{name:string;enabled?:boolean}> = ({name,enabled}) =>
  <FoundationStatusBadge tone={enabled === true ? 'success' : 'neutral'}>{name}: {enabled === true ? 'ON' : enabled === false ? 'OFF' : 'UNKNOWN'}</FoundationStatusBadge>;
