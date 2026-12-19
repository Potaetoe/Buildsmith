import {mergeTreePicks,planData,planReview,validateIds} from './upgrades.mjs';

const now = () => new Date().toISOString();
function check(condition,message) { if (!condition) throw new Error(message); }

export function saveTree(b,plan){
  retireUndo(b);
  const review=planReview(b);
  if(review?.planUpdate&&review.planUpdate.status!=='blocked')review.planUpdate.superseded=true;
  const old=b.treePlan||{version:plan.version,ids:plan.base};
  recordTree(b,old,b.treePlan?'Previous plan':'Before first plan');
  b.treePlan={...plan,date:now()};
}

export function recordTree(b,saved,label){
  const list=b.treeHistory??=[];
  list.unshift({version:saved.version,ids:[...saved.ids],label,date:now()});
  list.length=Math.min(list.length,25);
  return list[0];
}

export function retireUndo(b){
  if(b.ideaReview){
    delete b.ideaReview;
    if(b.news?.planUpdate?.canUndo)b.news.planUpdate={...b.news.planUpdate,canUndo:false,superseded:true};
  }
  const review=planReview(b);
  if(review?.planUpdate?.canUndo)review.planUpdate.canUndo=false;
  if(b.treeHistory?.[0])delete b.treeHistory[0].previous;
}

export function updateTree(b,{graph,keepDraft},previousUndo=false,report=planReview(b)){
  check(b.character&&report?.origin==='live'&&report.searches>0&&Array.isArray(report.treePicks),
    'Choose a live character review with passive suggestions.');
  check(!report.planUpdate?.canUndo,'These passive suggestions are already saved.');
  const {plan,...update}=mergeTreePicks({...b,research:report},graph);
  // Resolve display names locally, including for reports saved before this
  // feature. Only the numeric ID and the reason come from the CLI.
  if(graph&&report.snapshot===b.character.date){
    for(const pick of report.treePicks){
      const name=graph.nodes.find(n=>n.id===pick?.id)?.name;
      if(name)pick.name=name;
    }
  }
  if(previousUndo&&update.status==='unchanged'){
    update.canUndo=true;
    update.message+=' You can still undo the previous Codex update.';
  }
  if(plan){
    if(keepDraft)return report.planUpdate={status:'blocked',added:[],skipped:[],canUndo:false,
      message:'Your unsaved tree edits are safe. Save or discard them before applying the Codex suggestions.'};
    retireUndo(b);
    const before={version:plan.version,ids:plan.ids.filter(id=>!update.added.includes(id))};
    const entry=recordTree(b,before,'Before Codex review');
    // Keep the exact old basis, notes and timestamp for one-step undo, even
    // when the saved plan had been rebased onto a newer character import.
    entry.previous=b.treePlan??null;
    b.treePlan={...plan,date:now()};
  }
  return report.planUpdate=update;
}

export function undoTree(b,{graph,keepDraft}){
  const r=b.ideaReview??planReview(b),entry=b.treeHistory?.[0];
  check(!keepDraft,'Save or discard your pending tree edits before undoing a review.');
  check(graph&&b.character&&r?.snapshot===b.character.date&&r?.planUpdate?.canUndo&&entry&&Object.hasOwn(entry,'previous'),
    'This plan has changed. Compare earlier allocations in the passive tree.');
  const previous=entry.previous;
  if(previous){
    const target=planData({...b,treePlan:previous},graph);
    check(!target.warning,target.warning);
    validateIds(graph,target.plannedIds);
  }
  retireUndo(b);
  recordTree(b,b.treePlan,'Codex review');
  if(previous)b.treePlan=previous;
  else delete b.treePlan;
  r.planUpdate={status:'undone',message:'Restored the passive plan from before the Codex review.',
    added:[],skipped:[],canUndo:false};
  if(r.ideaDate&&b.news)b.news.planUpdate=r.planUpdate;
  return r.planUpdate;
}
