import { Employee } from '../types';
import { ApiService } from './api';

/** One bounded session-scoped directory cache; employees require the same CNE authorization scope. */
export function getCachedOfficers(cneId?:string):Employee[]|null {return ApiService.getCachedOfficerDirectory(cneId);}
export function isOfficersInFlight(cneId?:string):boolean {return ApiService.isOfficerDirectoryPending(cneId);}
export async function loadOfficersSingleFlight(force=false,cneId?:string):Promise<Employee[]> {
  try{
    const res=await ApiService.getOfficersDropdown(cneId?{cneId}:undefined,force&&!isOfficersInFlight(cneId));
    if(res.success&&Array.isArray(res.data)&&res.data.length)return res.data;
    throw new Error(res.message||'Resource Person roster is empty or unavailable.');
  }catch(err){console.error('[officerLoader] Error fetching officers dropdown:',err);throw err;}
}
