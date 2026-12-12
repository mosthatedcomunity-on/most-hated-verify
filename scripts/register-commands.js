import { loadEnv } from '../lib/env.js';
import { getConfig } from '../lib/config.js';
import { registerCommands } from '../lib/commands.js';

loadEnv();

const config = getConfig({ headers: { host: 'localhost:3000' } });
const commands = await registerCommands(config);

console.log(commands.map((command) => `/${command.name}`).join(', '));
