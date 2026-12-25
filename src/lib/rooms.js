/** Whether `next` is an older save of the room already shown. Rooms without a version always count as new. */
export const isOutdated = (next, current) => next.roomId === current?.roomId && next.version < current.version;
