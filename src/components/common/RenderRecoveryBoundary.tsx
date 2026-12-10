import React from 'react';
import {recordQuizDiagnostic,type QuizDiagnosticAction} from '../../services/quizDiagnostics';

// Render failures must not unmount the entire shell. Event/API failures remain
// handled by their own workflow. No auto-reload, polling or network request.
export class RenderRecoveryBoundary extends React.Component<{
  children:React.ReactNode; scope:QuizDiagnosticAction; fallback?: (retry:()=>void)=>React.ReactNode;
},{failed:boolean;revision:number}> {
  state={failed:false,revision:0};
  static getDerivedStateFromError(){return {failed:true};}
  componentDidCatch(){recordQuizDiagnostic(this.props.scope,'render-error');}
  retry=()=>this.setState(s=>({failed:false,revision:s.revision+1}));
  render(){
    if(!this.state.failed)return <React.Fragment key={this.state.revision}>{this.props.children}</React.Fragment>;
    if(this.props.fallback)return this.props.fallback(this.retry);
    return <div role="alert" className="mx-auto max-w-xl space-y-3 rounded-xl border border-amber-200 bg-white p-4 text-slate-900 sm:p-6">
      <h2 className="font-bold">This screen could not be displayed</h2><p className="text-sm">A display error occurred. Saved records are not changed by this message. If you were submitting data, check its saved status before submitting again.</p>
      <div className="flex flex-wrap gap-2"><button type="button" onClick={this.retry} className="min-h-11 rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white">Retry screen</button><button type="button" onClick={()=>window.location.reload()} className="min-h-11 rounded-lg border px-4 py-2 text-sm font-bold">Reload application</button></div>
    </div>;
  }
}
