export const matchIds = ['demo','five-over','ind-nz-test','coast-cup'] as const
export type MatchId = typeof matchIds[number]
export const matches = {
  demo: {teams:['Mumbai Harbour','Chennai Coast'],format:'5 overs',lock:9253101},
  'coast-cup': {teams:['Mumbai Harbour','Chennai Coast'],format:'5 overs',lock:9253104},
  'five-over': {teams:['Bengaluru Blazers','Hyderabad Hawks'],format:'5 overs',lock:9253102},
  'ind-nz-test': {teams:['India','New Zealand'],format:'Test',lock:9253103},
} as const
export function isMatch(id:unknown):id is MatchId {
  return matchIds.some(match=>id===match)
}
