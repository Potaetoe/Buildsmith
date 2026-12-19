import {filterOptions} from './filter.mjs';
import {check,revise,str} from './build-profile.mjs';

const switches=['sync','cloud','followUp','shareTrials','autoExport','autoApply'];
const choices={
  coachFocus:['all','skills','gear','tips'],gearPriority:['balanced','defence','offence','attributes'],
  focus:Object.keys(filterOptions.focus),stage:Object.keys(filterOptions.stage)
};

export function configure(state,b,data){
  const options=data.options;
  check(options&&typeof options==='object'&&!Array.isArray(options),'Choose a setting.');
  for(const [key,value] of Object.entries(options)){
    if(switches.includes(key)){
      check(typeof value==='boolean','Choose on or off.');
      (state.preferences??={})[key]=value;
    }else{
      check(key==='goalGem'?typeof value==='boolean':Object.hasOwn(choices,key)&&choices[key].includes(value),'Unknown build setting.');
      (b.preferences??={})[key]=value;
    }
  }
  if(data.setup){
    const goal=str(data.setup.goal,12000,true),rotation=str(data.setup.rotation,12000);
    if(goal!==b.goal||rotation!==b.rotation)revise(b,{goal,rotation},'Set goal and rotation');
    b.setupComplete=true;
  }
}
