// Type definitions mirroring the backend API contract (see API_CONTRACT.md).

export type MediaType = 'VIDEO' | 'AUDIO' | 'IMAGE';
export type TrackType = 'VIDEO' | 'AUDIO' | 'TEXT';
export type ClipType = 'VIDEO' | 'AUDIO' | 'IMAGE' | 'TEXT' | 'SHAPE';

export type ShapeKind = 'rectangle' | 'ellipse' | 'line';

export type ExportStatus = 'QUEUED' | 'RENDERING' | 'DONE' | 'FAILED';
export type ExportFormat = 'MP4' | 'GIF' | 'MP3';
export type ExportResolution = '480p' | '720p' | '1080p' | '4K';

export interface Clip {
  id: string;
  type: ClipType;
  /** null for TEXT clips */
  assetId: string | null;
  /** position on the timeline (sec) */
  start: number;
  /** clip length on the timeline (sec) */
  duration: number;
  /** trim start within the source (sec) */
  inPoint: number;
  /** 0..1 (audio/video) */
  volume: number;
  /** Noise suppression / audio cleanup, applied on export (VIDEO/AUDIO). */
  denoise?: boolean;
  /** overlay position (TEXT/IMAGE) */
  x?: number;
  y?: number;
  scale?: number;
  /** TEXT only */
  text?: string;
  fontSize?: number;
  color?: string;
  fontFamily?: string;
  /** Video effects (VIDEO/IMAGE) */
  brightness?: number; // -1..1, 0 = normal
  contrast?: number; // 0..2, 1 = normal
  saturation?: number; // 0..3, 1 = normal
  gamma?: number; // 0.1..3, 1 = normal
  hue?: number; // -180..180 degrees
  rotation?: number; // degrees, clockwise
  reverse?: boolean; // play clip backwards (VIDEO/AUDIO), export-only
  /** Ken Burns pan/zoom (VIDEO/IMAGE) */
  panZoom?: string; // 'zoomIn' | 'zoomOut' | 'panLeft' | 'panRight' | 'panUp' | 'panDown'
  panZoomAmount?: number; // peak zoom factor (1.05..3)
  removeBackground?: boolean; // AI matting (rembg) applied on export
  /** Green screen / chroma key (VIDEO/IMAGE), applied on export. */
  chromaKey?: boolean;
  chromaColor?: string;
  chromaSimilarity?: number;
  /** Playback speed (VIDEO/AUDIO): 1 = normal, 2 = 2x, 0.5 = slow-mo. */
  speed?: number;
  /** Picture-in-picture: composited over the base video at x/y, sized to pipWidth (project px). */
  pip?: boolean;
  pipWidth?: number;
  /** Transition INTO this clip from the previous clip (xfade name) */
  transitionType?: string;
  transitionDuration?: number;
  /** Graphics overlay (SHAPE). Position uses x/y (project px); color is the fill. */
  shape?: ShapeKind;
  shapeWidth?: number; // project px
  shapeHeight?: number; // project px
  cornerRadius?: number; // project px (rectangle)
  opacity?: number; // 0..1
}

export interface Track {
  id: string;
  type: TrackType;
  clips: Clip[];
}

export interface Timeline {
  version: number;
  tracks: Track[];
}

export interface Project {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  createdAt: string;
  updatedAt: string;
  timeline: Timeline;
}

export interface MediaAsset {
  id: string;
  projectId: string;
  originalName: string;
  type: MediaType;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  url: string;
  thumbnailUrl: string;
  createdAt: string;
}

export interface ExportJob {
  id: string;
  projectId: string;
  status: ExportStatus;
  /** 0..1 */
  progress: number;
  format: ExportFormat;
  resolution: ExportResolution;
  fps: number;
  downloadUrl: string;
  error: string | null;
  createdAt: string;
}

// ---- Request payloads ----

export interface CreateProjectInput {
  name: string;
  width?: number;
  height?: number;
  fps?: number;
}

export interface UpdateProjectInput {
  name?: string;
  timeline?: Timeline;
  width?: number;
  height?: number;
}

export interface StartExportInput {
  format: ExportFormat;
  resolution: ExportResolution;
  fps: number;
  compression: 'low' | 'medium' | 'high';
}

// ---- AI assist ----

export type AssistActionType =
  | 'deleteClip'
  | 'setTrackVolume'
  | 'setClipVolume'
  | 'splitClip'
  | 'addText'
  | 'addVoiceover'
  | 'removeTrack'
  | 'setProperty'
  | 'duplicateClip'
  | 'addShape'
  | 'applyTemplate'
  | 'setAspectRatio'
  | 'addStockMedia'
  | 'generateCaptions';

export interface AssistAction {
  type: AssistActionType;
  clipId?: string;
  trackId?: string;
  volume?: number;
  atSec?: number;
  text?: string;
  start?: number;
  duration?: number;
  /** generic property tool */
  target?: string;
  property?: string;
  numberValue?: number;
  stringValue?: string;
  boolValue?: boolean;
}

export interface AssistResponse {
  reply: string;
  actions: AssistAction[];
  engine: 'claude' | 'rules';
  notice?: string;
}
