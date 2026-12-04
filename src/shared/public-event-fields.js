/**
 * The public names an EventBase event goes by wherever VectFox gives one out: the public API's eventBase.listEvents()
 * and eventBase.search(), and the events /vf-search gives with return=object. Pure: no host, no feature.
 */

/**
 * Each public name of an event with the feed's field it reads (features/eventbase/eventbase-feed.js). A public name
 * stays when its field is renamed inside VectFox.
 */
export const PUBLIC_EVENT_FIELDS = Object.freeze({
    eventId: 'event_id',
    summary: 'summary',
    cause: 'cause',
    result: 'result',
    characters: 'characters',
    locations: 'locations',
    importance: 'importance',
    storyTime: 'DateTime',
    sceneTime: 'scene_time',
    windowStart: 'source_window_start',
    windowEnd: 'source_window_end',
    cursor: 'change_number',
});

/**
 * One event by its public names, frozen, its lists copied and frozen too.
 * @param {object} event - With the feed's fields (features/eventbase/eventbase-feed.js)
 * @returns {Readonly<object>}
 */
export function publicEventOf(event) {
    return Object.freeze(Object.fromEntries(Object.entries(PUBLIC_EVENT_FIELDS).map(([name, field]) => {
        const value = event[field];
        return [name, Array.isArray(value) ? Object.freeze([...value]) : value];
    })));
}
