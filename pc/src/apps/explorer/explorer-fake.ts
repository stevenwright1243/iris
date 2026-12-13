// The fake of File Explorer's part of the Windows port (explorer-port.ts),
// for the tests: its fields in the fake PC, and the fake port that reads
// and records them. Only tests import it (through test-server.ts).
import type { SharedFakeState } from '../../fake-shared';
import type { ExplorerPort } from './explorer-port';

/** What File Explorer's fake was asked to do. */
export type ExplorerInput =
  | { explorerSearch: true }
  | { closeExplorer: true }
  | { explorer: string }
  | { explorerShow: string };

export interface ExplorerFakeState {
  // How many File Explorer windows are open.
  explorerWindows: number;
  // The folder the File Explorer window in focus shows, if one has focus.
  explorerFolder: string | undefined;
  // The files selected in the File Explorer window in focus; undefined
  // with none in focus.
  explorerSelection: string[] | undefined;
  // Whether a File Explorer window has focus outside a text box, so typing
  // goes to its search box first.
  explorerSearch: boolean;
}

export const freshExplorerFake = (): ExplorerFakeState => ({
  explorerWindows: 2,
  explorerFolder: undefined,
  explorerSelection: undefined,
  explorerSearch: false,
});

export const fakeExplorerPort = (
  fake: ExplorerFakeState & Pick<SharedFakeState, 'input' | 'missingFiles'>,
): ExplorerPort => ({
  closeExplorerWindows: () => {
    fake.input.push({ closeExplorer: true });
    return fake.explorerWindows;
  },
  explorerFolder: async () => fake.explorerFolder,
  openInExplorer: async (folder) => {
    fake.input.push({ explorer: folder });
    return true;
  },
  showInExplorer: async (file) => {
    fake.input.push({ explorerShow: file });
    return true;
  },
  folderExists: (folder) => !fake.missingFiles.includes(folder),
  explorerSelection: async () => fake.explorerSelection,
  toExplorerSearch: async () => {
    if (fake.explorerSearch) {
      fake.input.push({ explorerSearch: true });
    }
  },
});
