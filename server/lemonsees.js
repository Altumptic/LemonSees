#!/usr/bin/env node
// `lemonsees <команда>`: стан, хости, інциденти, правила, перевірка журналу аудиту. Уся логіка — у cli.js.
import { launch, main } from "./cli.js";

launch(main, "lemonsees", "Run 'lemonsees --help' for the commands.");
