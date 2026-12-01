import type { WorkflowArtifactRef } from '../components/workflow/types';

export type MultimodalSlotKind = 'image' | 'video' | 'audio';
export type MultimodalSlotRole =
  | 'first_frame'
  | 'last_frame'
  | 'reference_image'
  | 'reference_video'
  | 'reference_audio'
  | 'style_ref'
  | 'control_net'
  | 'unassigned';

export type MultimodalSlot = {
  kind: MultimodalSlotKind;
  href: string;
  mimeType: string;
  artifactRef?: WorkflowArtifactRef;
  role?: MultimodalSlotRole | string;
  label?: string;
};

export type VideoAspectRatio =
  | '16:9'
  | '9:16'
  | '1:1'
  | '4:3'
  | '3:4'
  | '3:2'
  | '2:3'
  | '4:5'
  | '5:4'
  | '1:4'
  | '4:1'
  | '1:8'
  | '8:1'
  | '21:9'
  | '9:21'
  | 'adaptive';
