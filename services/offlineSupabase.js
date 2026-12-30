import { demoInterview, demoUser } from '../lib/offline.js';

const key = 'voice-recruiter-phase1a-demo';
const authKey = key + '-auth';

export function createOfflineSupabase(storage, { id = () => globalThis.crypto.randomUUID() } = {}) {
  const listeners = new Set();
  const user = () => storage()?.getItem(authKey) ? demoUser : null;
  const notify = (event) => listeners.forEach((listener) => listener(event));

  function read() {
    const saved = storage()?.getItem(key);
    return saved ? JSON.parse(saved) : {
      Users: [],
      interviews: [demoInterview()],
      interview_results: [],
    };
  }

  function from(table) {
    let operation = 'select';
    let fields;
    let values;
    let order;
    let limit;
    let cardinality;
    let upsertOptions;
    const filters = [];

    const query = {
      select(selection = '*') { fields = selection; return query; },
      eq(field, value) { filters.push([field, value]); return query; },
      order(field, options) { order = [field, options]; return query; },
      limit(count) { limit = count; return query; },
      single() { cardinality = 'single'; return query; },
      maybeSingle() { cardinality = 'optional'; return query; },
      insert(row) { operation = 'insert'; values = row; return query; },
      upsert(row, options) { operation = 'upsert'; values = row; upsertOptions = options; return query; },
      delete() { operation = 'delete'; return query; },
      then(resolve, reject) { return Promise.resolve().then(execute).then(resolve, reject); },
    };

    function execute() {
      const store = read();
      if (!Object.hasOwn(store, table)) return { data: null, error: { message: 'Unsupported offline table.' } };
      const matches = (row) => filters.every(([field, value]) => row[field] === value);
      let rows = store[table].filter(matches);
      if (operation === 'insert' || operation === 'upsert') {
        rows = [].concat(values).map((row) => ({
          id: id(), created_at: new Date().toISOString(), ...row,
        }));
        if (operation === 'upsert') {
          const conflict = upsertOptions.onConflict;
          const conflictWith = (existing, row) => existing[conflict] === row[conflict];
          if (upsertOptions.ignoreDuplicates) {
            rows = rows.filter((row) => !store[table].some((existing) => conflictWith(existing, row)));
          } else {
            store[table] = store[table].filter((existing) => !rows.some((row) => conflictWith(existing, row)));
          }
        }
        store[table].push(...rows);
      } else if (operation === 'delete') {
        store[table] = store[table].filter((row) => !matches(row));
        if (table === 'interviews') {
          store.interview_results = store.interview_results.filter((result) =>
            !rows.some((row) => row.interview_id === result.interview_id)
          );
        }
      }

      if (operation !== 'select') storage()?.setItem(key, JSON.stringify(store));
      if (order) {
        const [field, { ascending }] = order;
        const by = field === 'id' ? 'created_at' : field;
        rows.sort((a, b) => String(a[by]).localeCompare(String(b[by])) * (ascending ? 1 : -1));
      }
      if (limit !== undefined) rows = rows.slice(0, limit);
      if (table === 'interviews' && fields?.includes('interview_results')) {
        rows = rows.map((row) => ({
          ...row,
          interview_results: store.interview_results.filter((result) => result.interview_id === row.interview_id),
        }));
      }
      if ((cardinality && rows.length > 1) || (cardinality === 'single' && rows.length !== 1)) {
        return { data: null, error: { message: 'Expected one offline row.' } };
      }
      return { data: cardinality ? rows[0] ?? null : rows, error: null };
    }

    return query;
  }

  return {
    auth: {
      async getUser() { return { data: { user: user() } }; },
      async getSession() { return { data: { session: null } }; },
      async signInWithOAuth() {
        storage()?.setItem(authKey, '1');
        notify('SIGNED_IN');
        return { error: null };
      },
      async signOut() {
        storage()?.removeItem(authKey);
        notify('SIGNED_OUT');
        return { error: null };
      },
      onAuthStateChange(listener) {
        listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
      },
    },
    from,
  };
}
