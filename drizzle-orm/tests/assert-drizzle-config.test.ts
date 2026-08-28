import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pgClient from 'postgres';
import { describe, test } from 'vitest';
import { drizzle as postgresJsDrizzle } from '~/postgres-js/index.ts';
import { assertDrizzleConfig } from '~/utils.ts';

describe.concurrent('assertDrizzleConfig', () => {
	test('accepts config objects, including ones built only from newer keys', ({ expect }) => {
		// `{}` is a valid config: it means "connect from environment variables".
		expect(() => assertDrizzleConfig({})).not.toThrow();
		expect(() => assertDrizzleConfig({ connection: 'postgres://localhost/db' })).not.toThrow();
		expect(() => assertDrizzleConfig({ client: {} })).not.toThrow();
		expect(() => assertDrizzleConfig({ casing: 'snake_case' })).not.toThrow();

		// These carry no key that `isConfig()` knows about, so they must not be
		// mistaken for a client just because the key list is out of date.
		expect(() => assertDrizzleConfig({ relations: {} })).not.toThrow();
		expect(() => assertDrizzleConfig({ cache: {} })).not.toThrow();
		expect(() => assertDrizzleConfig({ jit: true })).not.toThrow();

		expect(() => assertDrizzleConfig(Object.assign(Object.create(null), { connection: 'x' }))).not.toThrow();
	});

	test('rejects database clients', ({ expect }) => {
		class Pool {
			options = { connectionString: 'postgres://localhost/db' };
		}

		// A callable client, as returned by postgres.js.
		expect(() => assertDrizzleConfig(pgClient('postgres://u:p@127.0.0.1:5432/db'))).toThrow(TypeError);
		// A class instance, as returned by node-postgres and friends.
		expect(() => assertDrizzleConfig(new Pool())).toThrow(TypeError);

		expect(() => assertDrizzleConfig(null)).toThrow(TypeError);
		expect(() => assertDrizzleConfig(undefined)).toThrow(TypeError);
		expect(() => assertDrizzleConfig(42)).toThrow(TypeError);
	});
});

describe.concurrent('drizzle() with a positionally passed client', () => {
	test('throws instead of silently connecting somewhere else', ({ expect }) => {
		const sql = pgClient('postgres://u:p@127.0.0.1:5432/db');

		try {
			// Previously this destructured the client as if it were a config,
			// found no `client`/`connection`, and built a second client from
			// driver defaults -- a working `db` pointed at the wrong database.
			expect(() => (postgresJsDrizzle as any)(sql)).toThrow(TypeError);

			// The supported form still returns the exact client it was given.
			expect(postgresJsDrizzle({ client: sql }).$client).toBe(sql);
		} finally {
			void sql.end();
		}
	});
});

describe.concurrent('every driver guards its config destructure', () => {
	// The guard has to be repeated per driver because each `drizzle()` hand-rolls
	// its own parameter handling -- there is no shared dispatch to put it in. This
	// keeps a new driver from silently reintroducing the bug by leaving it out.
	test('no driver destructures params[0] without asserting it first', ({ expect }) => {
		const src = join(__dirname, '..', 'src');
		const drivers = readdirSync(src, { recursive: true, encoding: 'utf-8' })
			.filter((f) => f.endsWith('driver.ts'));

		expect(drivers.length).toBeGreaterThan(20);

		const unguarded = drivers.filter((f) => {
			const code = readFileSync(join(src, f), 'utf-8');
			const destructuresParams = /const \{ *connection, *client,/.test(code);
			const guards = code.includes('assertDrizzleConfig(') || code.includes('isConfig(');
			return destructuresParams && !guards;
		});

		expect(unguarded).toEqual([]);
	});
});
