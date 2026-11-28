// slash-commands.js — SillyTavern's slash commands, where VectFox adds its own (§2 of InternalProject/Vectfox/plans/
// slash-commands.md): one command built from SillyTavern's own classes and added to its parser, with the `return=`
// argument SillyTavern's own commands take, and a command's value given back as that argument asks, through
// SillyTavern's return helper. SillyTavern shows an argument's default in its help but hands a command only the
// arguments a script gives, so each one left out reaches the command at its default. No other file reads those classes.
//
// SillyTavern's context comes from its page global, read at each call; its return helper is a module of its own.
import { slashCommandReturnHelper } from '../../../../../slash-commands/SlashCommandReturnHelper.js';

const getContext = () => globalThis.SillyTavern.getContext();

/** SillyTavern's argument types, by the names VectFox's commands give them. */
const ARGUMENT_TYPE_KEYS = Object.freeze({ string: 'STRING', number: 'NUMBER', boolean: 'BOOLEAN' });

/**
 * One of VectFox's commands, added to SillyTavern's slash commands.
 * @param {object} command
 * @param {string} command.name - The command, without its slash
 * @param {string} command.helpString - What /help says of it
 * @param {string} command.returns - What it gives the pipe, as /help says it
 * @param {(named: Record<string, unknown>, unnamed: string) => (string|Promise<string>)} command.callback - Runs it,
 *   given its named arguments by name, each one left out at its default, and the text after them, and answers what
 *   goes to the pipe
 * @param {Array<{name: string, description: string, type: 'string'|'number'|'boolean', isRequired?: boolean,
 *   defaultValue?: string, choices?: Array<{value: string, description: string}>}>} [command.namedArguments] - Choices
 *   are the only values the argument takes
 * @param {{description: string, type: 'string'|'number'|'boolean', isRequired?: boolean,
 *   choices?: Array<{value: string, description: string}>}|null} [command.unnamedArgument] - Choices are offered as it
 *   is typed, as SillyTavern's own on/off/toggle commands offer theirs, the command reading what it is given
 * @param {{defaultValue: string, isObjectAllowed: boolean}|null} [command.returnArgument] - SillyTavern's own `return=`
 *   argument, with the choice taken when it is left out and whether `object` is among its choices
 */
export function registerVectFoxCommand({ name, helpString, returns, callback, namedArguments = [], unnamedArgument = null, returnArgument = null }) {
    const { SlashCommandParser, SlashCommand, SlashCommandArgument, SlashCommandNamedArgument, SlashCommandEnumValue, ARGUMENT_TYPE } = getContext();
    const typeListOf = type => [ARGUMENT_TYPE[ARGUMENT_TYPE_KEYS[type]]];
    const namedArgumentList = namedArguments.map(argument => SlashCommandNamedArgument.fromProps({
        name: argument.name,
        description: argument.description,
        typeList: typeListOf(argument.type),
        isRequired: argument.isRequired ?? false,
        defaultValue: argument.defaultValue ?? null,
        enumList: (argument.choices ?? []).map(choice => new SlashCommandEnumValue(choice.value, choice.description)),
        forceEnum: Boolean(argument.choices),
    }));
    if (returnArgument) {
        namedArgumentList.push(SlashCommandNamedArgument.fromProps({
            name: 'return',
            description: 'How the value is given back',
            typeList: [ARGUMENT_TYPE.STRING],
            defaultValue: returnArgument.defaultValue,
            enumList: slashCommandReturnHelper.enumList({ allowObject: returnArgument.isObjectAllowed }),
            forceEnum: true,
        }));
    }
    const unnamedArgumentList = unnamedArgument
        ? [SlashCommandArgument.fromProps({
            description: unnamedArgument.description,
            typeList: typeListOf(unnamedArgument.type),
            isRequired: unnamedArgument.isRequired ?? false,
            enumList: (unnamedArgument.choices ?? []).map(choice => new SlashCommandEnumValue(choice.value, choice.description)),
        })]
        : [];
    const defaultValues = Object.fromEntries([
        ...namedArguments.filter(argument => typeof argument.defaultValue === 'string').map(argument => [argument.name, argument.defaultValue]),
        ...(returnArgument ? [['return', returnArgument.defaultValue]] : []),
    ]);
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name,
        helpString,
        returns,
        namedArgumentList,
        unnamedArgumentList,
        callback: (named, unnamed) => callback({ ...defaultValues, ...named }, typeof unnamed === 'string' ? unnamed : String(unnamed ?? '')),
    }));
}

/**
 * A command's value given back as its `return=` argument asks, through SillyTavern's return helper: to the pipe as
 * text, or as JSON for `object`, or shown in a toast, a popup or the chat, or logged.
 * @param {string} returnAs - The `return=` argument's value
 * @param {unknown} value
 * @param {(value: object) => string} toText - The value as text, for every choice but `object`
 * @returns {Promise<string>}
 */
export function commandReturnOf(returnAs, value, toText) {
    return slashCommandReturnHelper.doReturn(returnAs, value, { objectToStringFunc: toText });
}
