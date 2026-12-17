// The commands the phone app (through the server) and the settings window
// (through the preload bridge) can give, read the same way for both and
// handed to Iris core. Neither caller holds logic of its own about them.
// There is deliberately no command for changing the allowed phone: only the
// settings window can, through its own call (settings-window-calls.ts).
import { agentCommandIn } from './agent-routing';
import { DICTATION_STYLES, type Command, type ErrorMessage } from './contract';
import type { Answer, IrisCore } from './iris-core';

/**
 * The command in a request's body, or undefined if it isn't one this
 * version knows. Only the fields a command has are kept; anything else in
 * the body is ignored.
 */
export const commandIn = (body: unknown): Command | undefined => {
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  // (`do: what`: the field `do` into a variable named `what`, as `do` is
  // one of JavaScript's own words.)
  const {
    type,
    projectId,
    projectIds,
    name,
    folder,
    command,
    webAddress,
    shortcutId,
    do: what,
    on,
    threadId,
    app,
    force,
    words,
    word,
    heard,
    style,
  } = body as Record<string, unknown>;
  if (
    type === 'getAgentSettings' ||
    type === 'setCollection' ||
    type === 'setAgent'
  )
    return agentCommandIn(body);
  // `value is string`: where this check passes, TypeScript treats the value
  // as text.
  const isText = (value: unknown): value is string => typeof value === 'string';
  if (
    type === 'setDictationWords' &&
    Array.isArray(words) &&
    words.every(isText)
  ) {
    return { type, words };
  }
  if (
    type === 'addDictationWord' &&
    isText(word) &&
    (heard === undefined || isText(heard))
  ) {
    // (`...(x && {...})`: the field only when there's something heard.)
    return { type, word, ...(heard && { heard }) };
  }
  if (type === 'setDictationStyle') {
    const known = DICTATION_STYLES.find((each) => each === style);
    return known && { type, style: known };
  }
  if (
    type === 'shortcut' &&
    isText(shortcutId) &&
    (what === 'on' ||
      what === 'off' ||
      what === 'open' ||
      what === 'close' ||
      what === 'run' ||
      what === 'runWhenIdle')
  ) {
    return { type, shortcutId, do: what };
  }
  if (type === 'setThreadWatch' && typeof on === 'boolean') {
    return { type, on };
  }
  if (type === 'settleThread' && isText(threadId) && threadId !== '') {
    return { type, threadId };
  }
  if (type === 'closeApp' && isText(app) && app !== '') {
    return { type, app, ...(force === true && { force: true }) };
  }
  if (type === 'oneTab') {
    return { type };
  }
  if (
    (type === 'start' || type === 'stop' || type === 'removeProject') &&
    isText(projectId)
  ) {
    return { type, projectId };
  }
  if (type === 'scan') {
    return { type };
  }
  if (
    type === 'addProject' &&
    isText(folder) &&
    isText(command) &&
    (name === undefined || isText(name))
  ) {
    return { type, name, folder, command };
  }
  if (
    (type === 'addProjectFolder' ||
      type === 'removeProjectFolder' ||
      type === 'hideFolder' ||
      type === 'showFolder' ||
      type === 'listFolder') &&
    isText(folder)
  ) {
    return { type, folder };
  }
  if (
    type === 'editProject' &&
    isText(projectId) &&
    isText(command) &&
    (name === undefined || isText(name)) &&
    (webAddress === undefined || isText(webAddress))
  ) {
    return { type, projectId, name, command, webAddress };
  }
  if (
    type === 'reorderProjects' &&
    Array.isArray(projectIds) &&
    projectIds.every(isText)
  ) {
    return { type, projectIds };
  }
  return undefined;
};

/**
 * What a command answers: the full state after it, or the candidates for a
 * scan, or the folder listing for listFolder (`body`), or the error saying
 * why not.
 */
export type Reply =
  | { ok: true; body: object }
  | { ok: false; error: ErrorMessage };

/** Hands a command to Iris core and turns its answer into the reply. */
export const replyTo = async (
  core: IrisCore,
  command: Command,
): Promise<Reply> => {
  // Iris core's answer to a command that changes the state.
  const fromAnswer = (answer: Answer): Reply =>
    answer.ok ? { ok: true, body: answer.state } : answer;
  switch (command.type) {
    case 'getAgentSettings':
    case 'setCollection':
    case 'setAgent':
      return core.agents(command);
    case 'shortcut':
      return fromAnswer(core.shortcut(command.shortcutId, command.do));
    case 'setDictationWords':
      return fromAnswer(core.setDictationWords(command.words));
    case 'addDictationWord':
      return fromAnswer(core.addDictationWord(command.word, command.heard));
    case 'setDictationStyle':
      return fromAnswer(core.setDictationStyle(command.style));
    case 'setThreadWatch':
      return fromAnswer(core.setThreadWatch(command.on));
    case 'settleThread':
      return fromAnswer(await core.settleThread(command.threadId));
    case 'closeApp':
      return fromAnswer(
        await core.closeApp(command.app, command.force === true),
      );
    case 'oneTab':
      return fromAnswer(await core.oneTab());
    case 'start':
      return fromAnswer(await core.start(command.projectId));
    case 'stop':
      return fromAnswer(await core.stop(command.projectId));
    case 'scan':
      return { ok: true, body: core.scan() };
    case 'listFolder': {
      const answer = core.listFolder(command.folder);
      return answer.ok ? { ok: true, body: answer.listing } : answer;
    }
    case 'addProject':
      return fromAnswer(core.addProject(command));
    case 'addProjectFolder':
      return fromAnswer(core.addProjectFolder(command.folder));
    case 'removeProjectFolder':
      return fromAnswer(core.removeProjectFolder(command.folder));
    case 'hideFolder':
      return fromAnswer(core.setFolderHidden(command.folder, true));
    case 'showFolder':
      return fromAnswer(core.setFolderHidden(command.folder, false));
    case 'editProject':
      return fromAnswer(core.editProject(command));
    case 'reorderProjects':
      return fromAnswer(core.reorderProjects(command.projectIds));
    case 'removeProject':
      return fromAnswer(core.removeProject(command.projectId));
  }
};
