export * from './tunnel';

// Token hashing is deliberately NOT re-exported here: it needs node's `crypto`,
// and this index is imported by browsers. Node consumers reach it at
// `@constructive-db/machine-protocol/token`.

/**
 * Header a host names its machine with when it connects. A coordinate, not a
 * claim: the bearer credential is what authenticates.
 */
export const HEADER_MACHINE_ID = 'x-machine-id';

/**
 * Header naming the database the machine is enrolled in: which database to ask,
 * never permission to be there.
 */
export const HEADER_MACHINE_DATABASE = 'x-machine-database';
