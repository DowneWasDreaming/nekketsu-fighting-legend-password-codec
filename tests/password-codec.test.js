"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  PASSWORD_CHARS,
  NAME_CHARS,
  passwordNumberToChar,
  passwordCharToNumber,
} = require("../src/mappings.js");
const {
  encodeCharacter,
  encodeOfficialVariants,
  encodeAllAcceptedVariants,
  decodePassword,
  calculateBaseDigits,
  calculateBaseDigitsByCarry,
} = require("../src/password-codec.js");

const example = {
  name: "おうさま",
  blood: "AB",
  level: 18,
  month: 11,
  day: 27,
  job: "功夫家",
};

const minimum = {
  name: "     ",
  blood: "A",
  level: 1,
  month: 0,
  day: 0,
  job: "格斗家",
};

const validVectors = [
  [example, 12, 0, "むふゃぞっゅきばにゅきぉ"],
  [minimum, 0, 0, "ぁぁぁぁぁぁぁぁぁぁぁぜ"],
  [
    { name: "んんんんん", blood: "AB", level: 32, month: 15, day: 31, job: "柔道家" },
    13,
    0,
    "ゆぜけのゆぜけろろりぎし",
  ],
  [
    { name: "わをんーー", blood: "O", level: 17, month: 8, day: 4, job: "武术家" },
    9,
    0,
    "ぱよがなぺぶさにかぎおこ",
  ],
  [minimum, 2, 0, "ぃぃぃぃぃぃぃぃぃぃぃひ"],
  [minimum, 3, 0, "いいいいいいいいいいいぽ"],
  [example, 6, 0, "ぺはぽじそみぇなづみぇぇ"],
  [minimum, 0, 1, "ぁぁぁぁぁぁぁぁぁあぁそ"],
  [minimum, 0, 2, "ぁぁぁぁぁぁぁぁぁぃぁぞ"],
  [minimum, 0, 3, "ぁぁぁぁぁぁぁぁぁいぁた"],
];

test("全部已验证有效向量均精确匹配并可往返", () => {
  for (const [character, offset, reserved, expectedPassword] of validVectors) {
    const encoded = encodeCharacter(character, { offset, reserved });
    assert.equal(encoded.password, expectedPassword);
    const decoded = decodePassword(expectedPassword);
    assert.equal(decoded.ok, true);
    assert.equal(decoded.character.name, character.name.padEnd(5, " "));
    assert.equal(decoded.character.blood, character.blood);
    assert.equal(decoded.character.level, character.level);
    assert.equal(decoded.character.month, character.month);
    assert.equal(decoded.character.day, character.day);
    assert.equal(decoded.character.job, character.job);
    assert.equal(decoded.offset, offset);
    assert.equal(decoded.reserved, reserved);
  }
});

test("原始示例的基础数字和密码数字与规范一致", () => {
  const result = encodeCharacter(example, { offset: 12, reserved: 0 });
  assert.deepEqual(result.baseDigits, [51, 40, 54, 17, 22, 56, 0, 35, 30, 56]);
  assert.deepEqual(result.passwordDigits, [63, 52, 66, 29, 34, 68, 12, 47, 42, 68, 12, 8]);
});

test("官方模式只生成规定的八种偏移且保留位为 0", () => {
  const variants = encodeOfficialVariants(example);
  assert.deepEqual(variants.map((item) => item.offset), [0, 1, 4, 5, 8, 9, 12, 13]);
  assert.ok(variants.every((item) => item.reserved === 0 && item.officialStandard));
});

test("高级模式生成 56 条唯一且均可被解码的密码", () => {
  const variants = encodeAllAcceptedVariants(example);
  assert.equal(variants.length, 56);
  assert.equal(new Set(variants.map((item) => item.password)).size, 56);
  for (const variant of variants) {
    const decoded = decodePassword(variant.password);
    assert.equal(decoded.ok, true);
    assert.deepEqual(decoded.character, { ...example, name: "おうさま " });
    assert.equal(decoded.offset, variant.offset);
    assert.equal(decoded.reserved, variant.reserved);
  }
});

test("密码字符表的 77 个字符逐个往返", () => {
  assert.equal(PASSWORD_CHARS.length, 77);
  PASSWORD_CHARS.forEach((character, index) => {
    assert.equal(passwordNumberToChar(index), character);
    assert.equal(passwordCharToNumber(character), index);
  });
});

test("所有合法名字字符在五个槽位中均可往返", () => {
  for (const nameCharacter of NAME_CHARS) {
    for (let position = 0; position < 5; position += 1) {
      const slots = Array(5).fill(" ");
      slots[position] = nameCharacter;
      const character = { ...minimum, name: slots.join("") };
      const decoded = decodePassword(encodeCharacter(character).password);
      assert.equal(decoded.ok, true);
      assert.equal(decoded.character.name, character.name);
    }
  }
});

test("直接公式与逢 64 进位算法交叉验证", () => {
  let state = 0x13579bdf;
  const random = (maximum) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % maximum;
  };

  for (let index = 0; index < 500; index += 1) {
    const character = {
      name: Array.from({ length: 5 }, () => NAME_CHARS[random(NAME_CHARS.length)]).join(""),
      blood: ["A", "B", "O", "AB"][random(4)],
      level: random(32) + 1,
      month: random(16),
      day: random(32),
      job: ["格斗家", "武术家", "功夫家", "柔道家"][random(4)],
    };
    const reserved = random(4);
    assert.deepEqual(
      calculateBaseDigits(character, reserved),
      calculateBaseDigitsByCarry(character, reserved),
    );
  }
});

test("规范列出的六个非法名字坐标全部拒绝", () => {
  const invalidPasswords = [
    "ぁぅぁぁぁぁぁぁぁぁぁだ",
    "ぁぱぁぁぁぁぁぁぁぁぁが",
    "いぁぁぁぁぁぁぁぁぁぁた",
    "えべぁぁぁぁぁぁぁぁぁせ",
    "ぉぁぁぁぁぁぁぁぁぁぁつ",
    "ぉぅぁぁぁぁぁぁぁぁぁと",
  ];
  for (const password of invalidPasswords) {
    const result = decodePassword(password);
    assert.equal(result.ok, false);
    assert.equal(result.code, "INVALID_NAME_COORDINATE");
  }
});

test("非法偏移量和基础数字按精确错误类型拒绝", () => {
  for (const password of ["くくくくくくくくくくくぶ", "ろろろろろろろろろろろだ"]) {
    assert.equal(decodePassword(password).code, "OFFSET_OUT_OF_RANGE");
  }
  for (const password of ["ぁぁめぁぁぁぁぁぁぁぁぜ", "ぁぁぁぁぁぁぁぁぁめぁぜ", "ぁああああああああああて"]) {
    assert.equal(decodePassword(password).code, "BASE_DIGIT_OUT_OF_RANGE");
  }
});

test("长度、字符和校验错误提供明确错误代码", () => {
  assert.equal(decodePassword("ぁ").code, "INVALID_LENGTH");
  assert.equal(decodePassword("xxxxxxxxxxxx").code, "INVALID_PASSWORD_CHAR");
  assert.equal(decodePassword("むふゃぞっゅきばにゅきぁ").code, "CHECKSUM_MISMATCH");
});

test("编码器严格拒绝越界字段和非法名字字符", () => {
  for (const character of [
    { ...example, name: "おうさまんー" },
    { ...example, name: "漢字" },
    { ...example, level: 33 },
    { ...example, month: 16 },
    { ...example, day: 32 },
  ]) {
    assert.throws(
      () => encodeCharacter(character),
      (error) => error.code === "INVALID_ENCODER_INPUT",
    );
  }
});
