// The settings window's Projects and Project folders sections (part of the
// page, a renderer process). Everything the phone app can do with projects
// can be done here: add (one the project finder found, or a folder and
// command of the user's own), rename, change the command, reorder, remove,
// and add or remove project folders. Like the rest of the page it decides
// nothing: each button sends one of the phone app's own commands through
// `iris.send`, and the lists are drawn from the full state Iris core sends
// back, so a change made on the phone shows here straight away too.
import type { IrisBridge } from './bridge';
import type { Reply } from './commands';
import type {
  Candidate,
  Candidates,
  Command,
  FullState,
  ProjectInfo,
} from './contract';
import { button, byId, element, textBox } from './page-dom';

// What is open in the Projects section besides the list: nothing, one
// project's edit form, the "remove it?" question for one project, or the
// add panel. What the user has typed lives here rather than in the boxes,
// because the lists are drawn again whenever a new full state arrives, and
// the boxes with them.
type Open =
  | { kind: 'none' }
  | {
      kind: 'edit';
      projectId: string;
      // Only what the user has typed (`?`: not there until they do). A box
      // left alone shows, and saves, what the project has now, so a rename
      // made on the phone while this form is open isn't undone by a save
      // here.
      name?: string;
      command?: string;
      webAddress?: string;
    }
  | { kind: 'remove'; projectId: string }
  | {
      kind: 'add';
      /** What the project finder offers that isn't a project yet. */
      found: Candidate[];
      /** The command picked for each found folder, by folder (a `Map`: a lookup table). */
      picked: Map<string, string>;
      name: string;
      folder: string;
      command: string;
    };

// A project's state in a word, as the phone app says it.
const STATE_WORDS: Record<ProjectInfo['state'], string> = {
  running: 'Running',
  stopped: 'Stopped',
  starting: 'Starting',
  failed: 'Failed',
  stopping: 'Stopping',
};

/** Draws the two sections and keeps them up to date. */
export const startProjects = (iris: IrisBridge) => {
  const list = byId('projects');
  const addButton = byId('add-project');
  const addPanel = byId('add-panel');
  const message = byId('projects-message');
  const unusableBox = byId('unusable');
  const folderList = byId('folders');
  const folderMessage = byId('folders-message');
  // (`as`: tells TypeScript which kind of element this one is; index.html
  // has it as a text box.)
  const newFolder = byId('new-folder') as HTMLInputElement;
  const addFolder = byId('add-folder');

  let state: FullState | undefined;
  let open: Open = { kind: 'none' };
  let unusable: string[] = [];
  // Whether `onUnusable` has brought the entries yet (see the first look).
  let heardUnusable = false;

  // Sends a command and shows why not, in Iris core's own words, if it's
  // refused. The new lists arrive by themselves, through `onState`. One
  // command at a time: a click while the last one is still on its way sends
  // nothing and answers `undefined`, so a double click can't add a project
  // twice. `undefined` too if the main process doesn't answer at all.
  let sending = false;
  const send = async (command: Command, messageLine: HTMLElement) => {
    if (sending) {
      return undefined;
    }
    sending = true;
    try {
      const reply = await iris.send(command);
      messageLine.textContent = reply.ok ? '' : reply.error.message;
      return reply;
    } catch (error) {
      messageLine.textContent = `The PC app didn't answer, so nothing was changed: ${String(error)}`;
      return undefined;
    } finally {
      sending = false;
    }
  };

  // What the project finder offers now that isn't a project already and
  // isn't hidden (Iris core says which are; the phone app lists the hidden
  // ones apart, to show again, and here they're simply left out).
  // `undefined` if the scan is refused or doesn't answer.
  const findNew = async (ask: () => Promise<Reply | undefined>) => {
    const reply = await ask();
    if (!reply?.ok) {
      return undefined;
    }
    // (`as`: a scan's reply is the candidates. `{ candidates }` and
    // `({ added, hidden })` take those fields out of the object by name.)
    const { candidates } = reply.body as Candidates;
    return candidates.filter(({ added, hidden }) => !added && !hidden);
  };

  const close = () => {
    open = { kind: 'none' };
    message.textContent = '';
    draw();
  };

  // One project's row: its name, state, folder and command, with its
  // buttons.
  const projectRow = (project: ProjectInfo, index: number, ids: string[]) => {
    const item = document.createElement('li');
    const about = element('div', '', 'about');
    const title = element('div', project.name);
    title.append(element('span', ` · ${STATE_WORDS[project.state]}`, 'detail'));
    about.append(
      title,
      element('div', project.folder, 'detail'),
      element('div', project.command, 'detail'),
    );
    // Moves this project one place up (-1) or down (+1): the same list of
    // ids with this one taken out (`splice`) and put back one place along.
    // The phone app's Move up and Move down send the same command, built
    // the same way; Iris core has no "move by one" of its own.
    const move = (by: number) => {
      const order = [...ids];
      order.splice(index, 1);
      order.splice(index + by, 0, project.id);
      void send({ type: 'reorderProjects', projectIds: order }, message);
    };
    const up = button('Up', () => move(-1));
    up.disabled = index === 0;
    const down = button('Down', () => move(1));
    down.disabled = index === ids.length - 1;
    item.append(
      about,
      up,
      down,
      button('Edit', () => {
        open = { kind: 'edit', projectId: project.id };
        message.textContent = '';
        draw();
      }),
      button('Remove', () => {
        open = { kind: 'remove', projectId: project.id };
        message.textContent = '';
        draw();
      }),
    );
    return item;
  };

  // The edit form, in the project's place in the list. (`Extract`: the
  // 'edit' one of the kinds of `Open` above.)
  const editForm = (
    editing: Extract<Open, { kind: 'edit' }>,
    project: ProjectInfo,
  ) => {
    const item = element('li', '', 'form');
    // Each box: what the user typed, or (`??`: if they typed nothing there)
    // what the project has now.
    const name = editing.name ?? project.name;
    const command = editing.command ?? project.command;
    const webAddress = editing.webAddress ?? project.webAddress ?? '';
    const save = async () => {
      const reply = await send(
        {
          type: 'editProject',
          projectId: editing.projectId,
          name,
          command,
          webAddress,
        },
        message,
      );
      // (`?.`: `reply` is undefined when nothing was sent or answered.)
      if (reply?.ok) {
        close();
      }
    };
    const buttons = element('div', '', 'buttons');
    buttons.append(
      button('Save', () => void save()),
      button('Cancel', close),
    );
    item.append(
      textBox('edit-name', 'Name', name, (text) => {
        editing.name = text;
      }),
      textBox('edit-command', 'Command', command, (text) => {
        editing.command = text;
      }),
      textBox(
        'edit-web-address',
        "Web address (optional, for the phone's Open button)",
        webAddress,
        (text) => {
          editing.webAddress = text;
        },
        'http://',
      ),
      buttons,
    );
    return item;
  };

  // The question before a project is taken off the list.
  const removeQuestion = (project: ProjectInfo) => {
    const item = element('li', '', 'form');
    const running = project.state === 'running' ? ' It keeps running.' : '';
    const remove = async () => {
      const reply = await send(
        { type: 'removeProject', projectId: project.id },
        message,
      );
      if (reply?.ok) {
        close();
      }
    };
    const buttons = element('div', '', 'buttons');
    buttons.append(
      button('Remove from Iris', () => void remove()),
      button('Cancel', close),
    );
    item.append(
      element(
        'div',
        `Remove "${project.name}" from Iris? Nothing on the PC is stopped or deleted.${running}`,
      ),
      buttons,
    );
    return item;
  };

  const drawProjects = () => {
    list.replaceChildren();
    // (`?.` and `??`: no projects until the first full state is here.)
    const projects = state?.projects ?? [];
    if (projects.length === 0) {
      list.append(
        element('li', 'No projects yet. Add one here or on the phone.'),
      );
      return;
    }
    const ids = projects.map(({ id }) => id);
    projects.forEach((project, index) => {
      if (open.kind === 'edit' && open.projectId === project.id) {
        list.append(editForm(open, project));
      } else if (open.kind === 'remove' && open.projectId === project.id) {
        list.append(removeQuestion(project));
      } else {
        list.append(projectRow(project, index, ids));
      }
    });
  };

  // The add panel: what the project finder found, then a folder and
  // command of the user's own.
  const drawAddPanel = () => {
    addPanel.replaceChildren();
    addButton.hidden = open.kind === 'add';
    if (open.kind !== 'add') {
      return;
    }
    const adding = open;
    const add = async (folder: string, command: string, name?: string) => {
      const reply = await send(
        { type: 'addProject', folder, command, name },
        message,
      );
      if (reply?.ok) {
        close();
      }
    };

    addPanel.append(element('h3', 'Found in your project folders'));
    const found = document.createElement('ul');
    if (adding.found.length === 0) {
      found.append(element('li', 'Nothing new found.'));
    }
    for (const candidate of adding.found) {
      const item = document.createElement('li');
      const about = element('div', '', 'about');
      about.append(
        element('div', candidate.name),
        element('div', candidate.folder, 'detail'),
      );
      item.append(about);
      const first = candidate.commands[0];
      if (first === undefined) {
        // No command found in it: its folder goes into the boxes below,
        // for the user to type one.
        item.append(
          button('Use this folder', () => {
            adding.folder = candidate.folder;
            adding.name = candidate.name;
            draw();
          }),
        );
      } else {
        const choice = document.createElement('select');
        for (const command of candidate.commands) {
          const option = document.createElement('option');
          option.textContent = command;
          option.value = command;
          choice.append(option);
        }
        choice.value = adding.picked.get(candidate.folder) ?? first;
        choice.addEventListener('change', () =>
          adding.picked.set(candidate.folder, choice.value),
        );
        item.append(
          choice,
          button('Add', () => void add(candidate.folder, choice.value)),
        );
      }
      found.append(item);
    }

    const buttons = element('div', '', 'buttons');
    buttons.append(
      button(
        'Add',
        // A blank name is left out, so Iris names it after its folder.
        () =>
          void add(
            adding.folder.trim(),
            adding.command,
            adding.name.trim() || undefined,
          ),
      ),
      button('Close', close),
    );
    addPanel.append(
      found,
      element('h3', 'Or a folder and command of your own'),
      textBox(
        'add-folder-path',
        'Folder (its full path)',
        adding.folder,
        (text) => {
          adding.folder = text;
        },
        'C:\\AI\\my-project',
      ),
      textBox(
        'add-command',
        'Command',
        adding.command,
        (text) => {
          adding.command = text;
        },
        'npm start',
      ),
      textBox('add-name', 'Name (optional)', adding.name, (text) => {
        adding.name = text;
      }),
      buttons,
    );
  };

  // The saved entries Iris can't use, each saying which one and why.
  const drawUnusable = () => {
    unusableBox.replaceChildren();
    unusableBox.hidden = unusable.length === 0;
    if (unusable.length === 0) {
      return;
    }
    const lines = document.createElement('ul');
    for (const line of unusable) {
      lines.append(element('li', line));
    }
    unusableBox.append(
      element(
        'div',
        "settings.json (in the data folder) has entries Iris can't use. They stay in the file and aren't shown on the phone:",
      ),
      lines,
    );
  };

  const drawFolders = () => {
    folderList.replaceChildren();
    const folders = state?.projectFolders ?? [];
    if (folders.length === 0) {
      folderList.append(element('li', 'No project folders.'));
    }
    for (const folder of folders) {
      const item = document.createElement('li');
      item.append(
        element('div', folder, 'about'),
        button(
          'Remove',
          () =>
            void send({ type: 'removeProjectFolder', folder }, folderMessage),
        ),
      );
      folderList.append(item);
    }
  };

  // Draws everything again. A text box that had the keyboard gets it back,
  // with the caret where it was: a new full state can arrive mid-typing
  // (a project starting, a change on the phone), and the boxes are rebuilt
  // with the lists.
  const draw = () => {
    // (`instanceof`: whether the element with the keyboard is a text box.)
    const active = document.activeElement;
    const typingIn = active instanceof HTMLInputElement ? active : undefined;
    const caret = typingIn?.selectionStart ?? null;
    drawProjects();
    drawAddPanel();
    drawUnusable();
    drawFolders();
    const again = typingIn?.id ? document.getElementById(typingIn.id) : null;
    if (again instanceof HTMLInputElement && again !== typingIn) {
      again.focus();
      again.setSelectionRange(caret, caret);
    }
  };

  addButton.addEventListener('click', () => {
    // Asks the project finder what it has, then opens the panel with it.
    // (`void`: started without waiting for it.)
    void (async () => {
      const found = await findNew(() => send({ type: 'scan' }, message));
      if (!found) {
        return;
      }
      open = {
        kind: 'add',
        found,
        picked: new Map(),
        name: '',
        folder: '',
        command: '',
      };
      draw();
    })();
  });

  addFolder.addEventListener('click', () => {
    void (async () => {
      const reply = await send(
        { type: 'addProjectFolder', folder: newFolder.value.trim() },
        folderMessage,
      );
      if (reply?.ok) {
        newFolder.value = '';
      }
    })();
  });

  // While the add panel is open, asks the project finder again, so a folder
  // added as a project elsewhere (on the phone) stops being offered here.
  // What the user has typed and picked is kept. It asks Iris directly, not
  // through `send`: a scan changes nothing, and mustn't wait behind, or wipe
  // the message of, a command the user gave.
  const findAgain = async () => {
    const found = await findNew(() =>
      iris.send({ type: 'scan' }).catch(() => undefined),
    );
    if (found && open.kind === 'add') {
      open.found = found;
      draw();
    }
  };

  iris.onState((latest) => {
    state = latest;
    // The project being edited or removed has gone (removed on the phone):
    // its form goes too.
    if (open.kind === 'edit' || open.kind === 'remove') {
      const { projectId } = open;
      if (!latest.projects.some(({ id }) => id === projectId)) {
        open = { kind: 'none' };
      }
    }
    if (open.kind === 'add') {
      void findAgain();
    }
    draw();
  });
  iris.onUnusable((entries) => {
    unusable = entries;
    heardUnusable = true;
    draw();
  });

  // The first look. Anything `onState` or `onUnusable` brought while these
  // two were being asked for is newer, so it stays. (`??=`: set only if
  // there is nothing there yet.)
  void (async () => {
    const first = await iris.fullState();
    const firstUnusable = await iris.unusableEntries();
    state ??= first;
    if (!heardUnusable) {
      unusable = firstUnusable;
    }
    draw();
  })();
};
