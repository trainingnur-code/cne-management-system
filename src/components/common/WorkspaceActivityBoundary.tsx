import React from 'react';
import { WorkspaceActivityLoading } from './WorkspacePage';

// Local recovery for an activity render/chunk failure. The parent stays mounted.
// React.lazy caches a rejected import; a real chunk failure may need a reload.
export class WorkspaceActivityBoundary extends React.Component<{title:string;onCancel:()=>void;children:React.ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<WorkspaceActivityLoading title={this.props.title} onCancel={this.props.onCancel} error/>:this.props.children;}
}
