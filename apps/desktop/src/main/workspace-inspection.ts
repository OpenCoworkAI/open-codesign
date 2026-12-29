import { inspectWorkspaceFiles, type WorkspaceInspection } from '@open-codesign/core';
import { buildWorkspaceArtifactMap } from './artifact-map';
import { listWorkspaceFilesAt } from './workspace-reader';

export async function inspectWorkspaceAt(workspaceRoot: string): Promise<WorkspaceInspection> {
  const files = await listWorkspaceFilesAt(workspaceRoot);
  const paths = files.map((file) => file.path);
  const base = inspectWorkspaceFiles(paths.map((file) => ({ file })));
  const artifactMap = await buildWorkspaceArtifactMap(workspaceRoot, paths);
  return artifactMap ? { ...base, artifactMap } : base;
}
