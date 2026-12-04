import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import terminalCss from '@xterm/xterm/css/xterm.css';
import { createClient } from '../client.js';
import { createCardTerminal } from './terminal.mjs';

window.__ModuleLoader__.load({ id: 'dsh-user-run-card', factory(require) {
  const react = require('react');
  return createClient(react, createCardTerminal(react, { Terminal, FitAddon, terminalCss }));
} });
