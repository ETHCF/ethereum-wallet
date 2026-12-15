import { keccak_256 as keccak256 } from '@noble/hashes/sha3.js';
import assert from 'assert';
import fs from 'fs';
import path from 'path';

import {
  ACCOUNT_RUNTIME_HEX,
  ACCOUNT_TEMPLATE_ADDRESS,
  ACCOUNT_TEMPLATE_INITCODE,
  DETERMINISTIC_DEPLOYER,
  MIGRATOR_ADDRESS,
  MIGRATOR_INITCODE,
  MIGRATOR_RUNTIME_HEX,
  accountInitcode,
  canarySalt,
  classifyAccountCode,
  create2Address,
  deployerCalldata,
  ecdsaDisabledDelegation,
  migrateCalldata,
} from '../../../../app/scripts/lib/pq/contracts';

const REFERENCE = path.join(
  __dirname,
  '../../../fixtures/hegota/reference/spamoor',
);

// Instructions used by these contracts, including the new ones of EIP-8141
// and EIP-7851.
const OPCODES = {
  0x00: 'stop',
  0x03: 'sub',
  0x14: 'eq',
  0x30: 'address',
  0x33: 'caller',
  0x35: 'calldataload',
  0x38: 'codesize',
  0x39: 'codecopy',
  0x54: 'sload',
  0x55: 'sstore',
  0x57: 'jumpi',
  0x5b: 'jumpdest',
  0x5f: 'push0',
  0x80: 'dup1',
  0xa7: 'setselfdelegate',
  0xaa: 'approve',
  0xb0: 'txparam',
  0xb3: 'frameparam',
  0xb4: 'hasclaim',
  0xf3: 'return',
  0xfd: 'revert',
};

function disassemble(hex) {
  const code = Buffer.from(hex.replace(/^0x/u, ''), 'hex');
  const out = [];
  for (let pc = 0; pc < code.length; pc++) {
    const op = code[pc];
    if (op >= 0x60 && op <= 0x7f) {
      const size = op - 0x5f;
      const value = BigInt(
        `0x${code.subarray(pc + 1, pc + 1 + size).toString('hex')}`,
      );
      out.push({ pc, op: 'push', value });
      pc += size;
    } else {
      assert.ok(OPCODES[op], `unknown opcode 0x${op.toString(16)} at ${pc}`);
      out.push({ pc, op: OPCODES[op] });
    }
  }
  return out;
}

// Reads a geas source as a list of instructions: labels become jumpdests,
// "push @label" a push of the label's offset (checked separately), and
// "#bytes 0xNN" the raw instruction.
function parseGeas(file) {
  const source = fs.readFileSync(path.join(REFERENCE, file), 'utf8');
  const out = [];
  for (const raw of source.split('\n')) {
    const line = raw.replace(/;.*$/u, '').trim();
    if (!line) {
      continue;
    }
    if (/^[a-z_]+:$/u.test(line)) {
      out.push({ op: 'jumpdest', label: line.slice(0, -1) });
    } else if (line.startsWith('#bytes')) {
      out.push({ op: OPCODES[Number(line.split(/\s+/u)[1])] });
    } else if (line.startsWith('push @')) {
      out.push({ op: 'push', label: line.slice(6) });
    } else if (line.startsWith('push ')) {
      out.push({ op: 'push', value: BigInt(line.slice(5)) });
    } else {
      out.push({ op: line });
    }
  }
  return out;
}

function assertMatchesSource(runtimeHex, file) {
  const ours = disassemble(runtimeHex);
  const source = parseGeas(file);
  assert.equal(ours.length, source.length, 'instruction count');
  const labels = {};
  source.forEach((instruction, i) => {
    if (instruction.op === 'jumpdest') {
      labels[instruction.label] = ours[i].pc;
    }
  });
  source.forEach((instruction, i) => {
    assert.equal(ours[i].op, instruction.op, `instruction ${i}`);
    if (instruction.label && instruction.op === 'push') {
      assert.equal(
        Number(ours[i].value),
        labels[instruction.label],
        `@${instruction.label}`,
      );
    } else if (instruction.value !== undefined) {
      assert.equal(ours[i].value, instruction.value, `instruction ${i} value`);
    }
  });
  // Every jump lands on a jumpdest.
  ours.forEach((instruction, i) => {
    if (instruction.op === 'jumpi') {
      const target = Number(ours[i - 1].value);
      assert.equal(ours.find((x) => x.pc === target)?.op, 'jumpdest');
    }
  });
}

describe('post-quantum account contracts', function () {
  it('assembles account.geas', function () {
    assertMatchesSource(
      ACCOUNT_RUNTIME_HEX,
      'scenarios_frametx-lean_account.geas',
    );
  });

  it('assembles migrator.geas, ending on SETSELFDELEGATE', function () {
    assertMatchesSource(
      MIGRATOR_RUNTIME_HEX,
      'scenarios_frametx-lean_migrator.geas',
    );
    assert.ok(MIGRATOR_RUNTIME_HEX.endsWith('a7'));
  });

  it('keeps the account code a valid delegate target', function () {
    const ops = disassemble(ACCOUNT_RUNTIME_HEX).map((x) => x.op);
    assert.ok(!ops.includes('setselfdelegate'));
    assert.ok(!ACCOUNT_RUNTIME_HEX.startsWith('0xef'));
    for (const op of [
      'approve',
      'txparam',
      'frameparam',
      'hasclaim',
      'sload',
    ]) {
      assert.ok(ops.includes(op), op);
    }
  });

  it('wraps the runtimes in a constructor that returns them', function () {
    for (const [initcode, runtime] of [
      [ACCOUNT_TEMPLATE_INITCODE, ACCOUNT_RUNTIME_HEX],
      [MIGRATOR_INITCODE, MIGRATOR_RUNTIME_HEX],
    ]) {
      const ops = disassemble(initcode);
      assert.deepEqual(
        ops.slice(0, 9).map((x) => x.op),
        [
          'push',
          'codesize',
          'sub',
          'dup1',
          'push',
          'push0',
          'codecopy',
          'push0',
          'return',
        ],
      );
      assert.equal(Number(ops[0].value), 11);
      assert.equal(Number(ops[4].value), 11);
      assert.ok(initcode.endsWith(runtime.slice(2)));
      assert.equal((initcode.length - 2) / 2, 11 + (runtime.length - 2) / 2);
    }
  });

  it('stores the key hash in a canary account before returning its code', function () {
    const keyHash = `0x${'ab'.repeat(32)}`;
    const initcode = accountInitcode(keyHash);
    const ops = disassemble(initcode);
    assert.equal(ops[0].op, 'push');
    assert.equal(ops[0].value, BigInt(keyHash));
    assert.equal(ops[1].op, 'push');
    assert.equal(ops[1].value, 0n);
    assert.equal(ops[2].op, 'sstore');
    // The constructor copies from just after itself: 36 + 11 bytes in.
    assert.equal(Number(ops[3].value), 47);
    assert.ok(initcode.endsWith(ACCOUNT_RUNTIME_HEX.slice(2)));
    assert.throws(() => accountInitcode('0x1234'), /32 bytes/u);
  });

  it('derives CREATE2 addresses through the deterministic deployer', function () {
    const expected = (initcode, salt) =>
      `0x${Buffer.from(
        keccak256(
          Buffer.concat([
            Buffer.from('ff', 'hex'),
            Buffer.from(DETERMINISTIC_DEPLOYER.slice(2), 'hex'),
            Buffer.from(salt.slice(2), 'hex'),
            keccak256(Buffer.from(initcode.slice(2), 'hex')),
          ]),
        ),
      )
        .subarray(12)
        .toString('hex')}`;
    const zero = `0x${'00'.repeat(32)}`;
    assert.equal(
      ACCOUNT_TEMPLATE_ADDRESS,
      expected(ACCOUNT_TEMPLATE_INITCODE, zero),
    );
    assert.equal(MIGRATOR_ADDRESS, expected(MIGRATOR_INITCODE, zero));
    const salt = canarySalt(`0x${'11'.repeat(32)}`);
    assert.equal(
      create2Address(ACCOUNT_TEMPLATE_INITCODE, salt),
      expected(ACCOUNT_TEMPLATE_INITCODE, salt),
    );
    assert.equal(
      deployerCalldata(MIGRATOR_INITCODE),
      `${zero}${MIGRATOR_INITCODE.slice(2)}`,
    );
  });

  it('encodes the migration calldata and the resulting delegation', function () {
    const keyHash = `0x${'11'.repeat(32)}`;
    const data = migrateCalldata(keyHash);
    assert.equal((data.length - 2) / 2, 64);
    assert.equal(data.slice(0, 66), keyHash);
    assert.equal(`0x${data.slice(-40)}`, ACCOUNT_TEMPLATE_ADDRESS);
    assert.equal(
      ecdsaDisabledDelegation(),
      `0xef0101${ACCOUNT_TEMPLATE_ADDRESS.slice(2)}`,
    );
    assert.throws(() => migrateCalldata('0x11'), /Invalid/u);
  });

  it('classifies account code', function () {
    assert.equal(classifyAccountCode('0x'), 'eoa');
    assert.equal(classifyAccountCode(undefined), 'eoa');
    assert.equal(
      classifyAccountCode(`0xef0100${'12'.repeat(20)}`),
      'delegated',
    );
    assert.equal(classifyAccountCode(ecdsaDisabledDelegation()), 'migrated');
    assert.equal(
      classifyAccountCode(
        ecdsaDisabledDelegation().toUpperCase().replace('0X', '0x'),
      ),
      'migrated',
    );
    assert.equal(
      classifyAccountCode(`0xef0101${'12'.repeat(20)}`),
      'foreign-ecdsa-disabled',
    );
    assert.equal(classifyAccountCode('0x6080'), 'contract');
  });
});
