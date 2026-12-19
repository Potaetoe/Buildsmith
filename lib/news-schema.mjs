export const game='Path of Exile 2';
const string={type:'string'};
const list=items=>({type:'array',items});
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const choice=(...values)=>({type:'string',enum:values});
export const statuses=['live','upcoming','demonstration','discovery','theory'];
export const details={relevance:string,mechanism:string,gain:string,requirements:string,timing:string,measure:string};
const schema=object({
  game:choice(game),patch:string,answer:string,checks:list(string),
  league:string,leagueStart:string,currentPatch:string,coverage:string,
  corrections:list(object({earlier:{type:'integer'},later:{type:'integer'},topic:string})),
  sources:list(object({
    game:choice(game),title:string,author:string,link:string,published:string,patch:string,
    status:choice(...statuses),summary:string,supersededBy:string
  })),
  ideas:list(object({
    kind:choice('upgrade','replay'),title:string,change:string,test:string,tradeoff:string,...details,
    origin:choice('experiment','player'),confidence:choice('low','medium','high'),
    sourceIds:list({type:'integer'}),passiveIds:list({type:'integer'})
  }))
});

export function focusedSchema(mode){
  if(mode==='overview')return schema;
  const fields=schema.properties;
  return object({...fields,answerIds:list({type:'integer'}),
    ...(mode==='techniques'?{alreadyUsed:{type:'boolean'},skippedSteps:list(string)}:{}),
    verdict:mode==='impact'?choice('affected','reported','uncertain','no-confirmed-impact'):choice('techniques-found','no-match'),
    ideas:list(object({...fields.ideas.items.properties,difference:string,rule:string,applicability:choice('now','later','unknown'),
      ...(mode==='techniques'?{steps:list(string),addition:string,revisit:{type:'integer'},
        minLevel:{type:'integer'},minStrength:{type:'integer'},minDexterity:{type:'integer'},
        minIntelligence:{type:'integer'},freeSpirit:{type:'integer'},requiredSkills:list(string),requiredGear:list(string)}:{})}))});
}
