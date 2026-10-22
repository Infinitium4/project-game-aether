import { accountRequest, type SignedIn, type Profile } from './accounts';
import type { CosmeticCatalog } from '../../../contracts/economy';
import type { CreateMatch, MatchInfo } from '../game/network/protocol';
export interface ManagedAccount {
  user_id:string;username:string;display_name:string;role:'user'|'admin';disabled:boolean;
  created_at:string;coins:number;xp:number;equipped_skin:string;active_sessions:number;matches:number;
}
export interface ControlOverview {
  accounts:number;new_accounts_24h:number;active_sessions:number;matches_played:number;
  live_matches:number;practice_matches:number;database_ready:boolean;tick_hz:number;snapshot_hz:number;
  active_connections:number;connection_limit:number;catalog:CosmeticCatalog;
}
export interface AuditEvent { operation_id:string;action:string;details:Record<string,unknown>;reason:string;created_at:string;actor:string|null;target:string|null }
export interface AccountChange {
  operation_id:string;reason:string;role?:'user'|'admin';disabled?:boolean;display_name?:string;password?:string;
  credits_delta?:number;xp_delta?:number;grant_skin?:string;revoke_sessions?:boolean;
}
export type PracticeAction = {action:'refill'|'respawn'}|{action:'teleport';spawn_index:number}|{action:'skin';skin_id:string}|{action:'invulnerable';enabled:boolean}|{action:'damage';amount:number};
const request=<T>(account:SignedIn,path:string,method='GET',data?:unknown) => accountRequest<T>(account.serverUrl,'/api/v2/control'+path,account.access_token,method,data);
export const controlOverview=(account:SignedIn)=>request<ControlOverview>(account,'/overview');
export const controlAccounts=(account:SignedIn,q='',offset=0)=>request<{accounts:ManagedAccount[];total:number}>(account,`/accounts?q=${encodeURIComponent(q)}&offset=${offset}`);
export const controlAudit=(account:SignedIn)=>request<{events:AuditEvent[]}>(account,'/audit');
export const controlRooms=(account:SignedIn)=>request<{rooms:MatchInfo[]}>(account,'/rooms');
export const controlCreate=(account:SignedIn,data:{operation_id:string;username:string;display_name:string;password:string;role:'user'|'admin';reason:string})=>request<Profile>(account,'/accounts','POST',data);
export const controlChange=(account:SignedIn,id:string,data:AccountChange)=>request<void>(account,`/accounts/${id}`,'POST',data);
export const controlClose=(account:SignedIn,id:string)=>request<void>(account,`/rooms/${id}/close`,'POST',{operation_id:crypto.randomUUID(),reason:'Fermeture manuelle depuis le dashboard'});
export const createPractice=(account:SignedIn,data:CreateMatch)=>request<MatchInfo>(account,'/practice','POST',data);
export const practiceAction=(account:SignedIn,id:string,data:PracticeAction)=>request<void>(account,`/practice/${id}`,'POST',data);
