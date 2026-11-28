/**
 * The host's slash commands (src/sillytavern/slash-commands.js, §2 of InternalProject/Vectfox/plans/slash-commands.md):
 * a VectFox command built from SillyTavern's own classes and added to its parser, its named arguments with their types
 * and choices, SillyTavern's return= argument with its own choices, an argument left out handed over at its default,
 * the text after the arguments offered its choices and handed over as a string, and a value given back through
 * SillyTavern's return helper.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    added: [],
    enumList: vi.fn(() => ['pipe', 'object']),
    doReturn: vi.fn(async () => 'given back'),
}));

vi.mock('../../../../slash-commands/SlashCommandReturnHelper.js', () => ({
    slashCommandReturnHelper: { enumList: host.enumList, doReturn: host.doReturn },
}));

class FakeEnumValue {
    constructor(value, description) {
        this.value = value;
        this.description = description;
    }
}
const fromProps = kind => ({ fromProps: props => ({ kind, ...props }) });

globalThis.SillyTavern = {
    getContext: () => ({
        SlashCommandParser: { addCommandObject: command => host.added.push(command) },
        SlashCommand: fromProps('command'),
        SlashCommandArgument: fromProps('unnamed'),
        SlashCommandNamedArgument: fromProps('named'),
        SlashCommandEnumValue: FakeEnumValue,
        ARGUMENT_TYPE: { STRING: 'string-type', NUMBER: 'number-type', BOOLEAN: 'boolean-type' },
    }),
};

const { commandReturnOf, registerVectFoxCommand } = await import('../src/sillytavern/slash-commands.js');

beforeEach(() => {
    host.added.length = 0;
    host.enumList.mockClear();
    host.doReturn.mockClear();
});

describe('registerVectFoxCommand', () => {
    it('adds one command with its help, its typed arguments and their choices', () => {
        registerVectFoxCommand({
            name: 'vf-harbor',
            helpString: 'Rings the harbor bell.',
            returns: 'the bell',
            callback: () => '',
            namedArguments: [
                { name: 'times', description: 'How many rings', type: 'number', defaultValue: '1' },
                { name: 'tone', description: 'Which bell', type: 'string', choices: [{ value: 'low', description: 'The low bell' }, { value: 'high', description: 'The high bell' }] },
            ],
            unnamedArgument: { description: 'What it says', type: 'string' },
        });
        expect(host.added).toHaveLength(1);
        const [command] = host.added;
        expect(command).toMatchObject({ kind: 'command', name: 'vf-harbor', helpString: 'Rings the harbor bell.', returns: 'the bell' });
        expect(command.namedArgumentList).toEqual([
            { kind: 'named', name: 'times', description: 'How many rings', typeList: ['number-type'], isRequired: false, defaultValue: '1', enumList: [], forceEnum: false },
            {
                kind: 'named', name: 'tone', description: 'Which bell', typeList: ['string-type'], isRequired: false, defaultValue: null,
                enumList: [new FakeEnumValue('low', 'The low bell'), new FakeEnumValue('high', 'The high bell')], forceEnum: true,
            },
        ]);
        expect(command.unnamedArgumentList).toEqual([{ kind: 'unnamed', description: 'What it says', typeList: ['string-type'], isRequired: false, enumList: [] }]);
    });

    it('offers the text after the arguments its choices, as SillyTavern\'s own on/off/toggle commands do, forcing none', () => {
        registerVectFoxCommand({
            name: 'vf-harbor', helpString: 'h', returns: 'r', callback: () => '',
            unnamedArgument: { description: 'Lamp', type: 'string', choices: [{ value: 'lit', description: 'Light it' }, { value: 'dark', description: 'Put it out' }] },
        });
        const [argument] = host.added[0].unnamedArgumentList;
        expect(argument.enumList).toEqual([new FakeEnumValue('lit', 'Light it'), new FakeEnumValue('dark', 'Put it out')]);
        expect(argument.forceEnum).toBeUndefined();
    });

    it('adds SillyTavern\'s return= argument with its own choices when a command asks for it', () => {
        registerVectFoxCommand({ name: 'vf-harbor', helpString: 'h', returns: 'r', callback: () => '', returnArgument: { defaultValue: 'object', isObjectAllowed: true } });
        expect(host.enumList).toHaveBeenCalledWith({ allowObject: true });
        expect(host.added[0].namedArgumentList).toEqual([
            { kind: 'named', name: 'return', description: 'How the value is given back', typeList: ['string-type'], defaultValue: 'object', enumList: ['pipe', 'object'], forceEnum: true },
        ]);
        expect(host.added[0].unnamedArgumentList).toEqual([]);
    });

    it('hands the callback the named arguments and the text after them as a string', async () => {
        const callback = vi.fn(() => 'rung');
        registerVectFoxCommand({ name: 'vf-harbor', helpString: 'h', returns: 'r', callback });
        expect(await host.added[0].callback({ times: '2' }, 'fog')).toBe('rung');
        expect(callback).toHaveBeenLastCalledWith({ times: '2' }, 'fog');
        host.added[0].callback({}, undefined);
        expect(callback).toHaveBeenLastCalledWith({}, '');
    });

    it('hands the callback each argument the script left out at its default, as SillyTavern only shows it in the help', () => {
        const callback = vi.fn(() => '');
        registerVectFoxCommand({
            name: 'vf-harbor', helpString: 'h', returns: 'r', callback,
            namedArguments: [
                { name: 'times', description: 'How many rings', type: 'number', defaultValue: '1' },
                { name: 'tone', description: 'Which bell', type: 'string' },
            ],
            returnArgument: { defaultValue: 'toast-text', isObjectAllowed: true },
        });
        host.added[0].callback({}, '');
        expect(callback).toHaveBeenLastCalledWith({ times: '1', return: 'toast-text' }, '');
        host.added[0].callback({ times: '3', tone: 'low', return: 'object' }, '');
        expect(callback).toHaveBeenLastCalledWith({ times: '3', tone: 'low', return: 'object' }, '');
    });
});

describe('commandReturnOf', () => {
    it('gives the value back through SillyTavern\'s return helper, with its text for every choice but object', async () => {
        const toText = value => `${value.bells} bells`;
        expect(await commandReturnOf('toast-text', { bells: 3 }, toText)).toBe('given back');
        expect(host.doReturn).toHaveBeenCalledWith('toast-text', { bells: 3 }, { objectToStringFunc: toText });
    });
});
