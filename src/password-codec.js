(function initCodec(root, factory) {
  const mappings =
    typeof module === "object" && module.exports
      ? require("./mappings.js")
      : root.NekketsuMappings;
  const api = factory(mappings);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.NekketsuCodec = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createCodec(mappings) {
  "use strict";

  if (!mappings) {
    throw new Error("缺少密码映射表，请先加载 mappings.js");
  }

  const {
    PASSWORD_CHARS,
    OFFICIAL_OFFSETS,
    BLOOD_TYPES,
    JOBS,
    passwordNumberToChar,
    passwordCharToNumber,
    nameCharToCoordinate,
    nameCoordinateToChar,
  } = mappings;

  class PasswordCodecError extends Error {
    constructor(code, message, details = {}) {
      super(message);
      this.name = "PasswordCodecError";
      this.code = code;
      Object.assign(this, details);
    }

    toJSON() {
      const result = { ok: false, code: this.code, message: this.message };
      for (const key of ["field", "position", "value", "expected", "actual"]) {
        if (this[key] !== undefined) result[key] = this[key];
      }
      return result;
    }
  }

  function fail(code, message, details) {
    return new PasswordCodecError(code, message, details);
  }

  function requireInteger(value, minimum, maximum, field) {
    if (!Number.isInteger(value) || value < minimum || value > maximum) {
      throw fail(
        "INVALID_ENCODER_INPUT",
        `${field} 必须是 ${minimum}～${maximum} 之间的整数`,
        { field, value },
      );
    }
  }

  function prepareCharacter(character) {
    if (!character || typeof character !== "object") {
      throw fail("INVALID_ENCODER_INPUT", "角色数据必须是对象", {
        field: "character",
        value: character,
      });
    }

    if (typeof character.name !== "string") {
      throw fail("INVALID_ENCODER_INPUT", "名字必须是字符串", {
        field: "name",
        value: character.name,
      });
    }

    const nameChars = Array.from(character.name);
    if (nameChars.length > 5) {
      throw fail("INVALID_ENCODER_INPUT", "名字最多只能有 5 个字符", {
        field: "name",
        value: character.name,
      });
    }

    while (nameChars.length < 5) nameChars.push(" ");
    const nameCoordinates = nameChars.map((characterValue, index) => {
      const coordinate = nameCharToCoordinate(characterValue);
      if (coordinate === undefined) {
        throw fail(
          "INVALID_ENCODER_INPUT",
          `名字第 ${index + 1} 格包含不支持的字符`,
          { field: "name", position: index + 1, value: characterValue },
        );
      }
      return coordinate;
    });

    const blood = BLOOD_TYPES.indexOf(character.blood);
    if (blood === -1) {
      throw fail("INVALID_ENCODER_INPUT", "血型必须是 A、B、O 或 AB", {
        field: "blood",
        value: character.blood,
      });
    }

    const job = JOBS.indexOf(character.job);
    if (job === -1) {
      throw fail("INVALID_ENCODER_INPUT", "职业不在支持范围内", {
        field: "job",
        value: character.job,
      });
    }

    requireInteger(character.level, 1, 32, "level");
    requireInteger(character.month, 0, 15, "month");
    requireInteger(character.day, 0, 31, "day");

    return {
      name: nameChars.join(""),
      nameCoordinates,
      blood,
      level: character.level - 1,
      month: character.month,
      day: character.day,
      job,
    };
  }

  function packPreparedCharacter(prepared, reserved) {
    const [n1, n2, n3, n4, n5] = prepared.nameCoordinates;
    const { blood: b, level: l, month: m, day: d, job: c } = prepared;
    return [
      16 * b + Math.floor(n1 / 16),
      4 * (n1 % 16) + Math.floor(n2 / 64),
      n2 % 64,
      Math.floor(n3 / 4),
      16 * (n3 % 4) + Math.floor(n4 / 16),
      4 * (n4 % 16) + Math.floor(n5 / 64),
      n5 % 64,
      2 * l + Math.floor(m / 8),
      8 * (m % 8) + Math.floor(d / 4),
      16 * (d % 4) + 4 * c + reserved,
    ];
  }

  function packPreparedCharacterByCarry(prepared, reserved) {
    const [n1, n2, n3, n4, n5] = prepared.nameCoordinates;
    const { blood: b, level: l, month: m, day: d, job: c } = prepared;
    const digits = [
      16 * b,
      4 * n1,
      n2,
      0,
      16 * n3,
      4 * n4,
      n5,
      2 * l,
      8 * m,
      16 * d + 4 * c + reserved,
    ];
    for (let index = digits.length - 1; index >= 1; index -= 1) {
      const carry = Math.floor(digits[index] / 64);
      digits[index] %= 64;
      digits[index - 1] += carry;
    }
    return digits;
  }

  function calculateBaseDigits(character, reserved = 0) {
    requireInteger(reserved, 0, 3, "reserved");
    return packPreparedCharacter(prepareCharacter(character), reserved);
  }

  function calculateBaseDigitsByCarry(character, reserved = 0) {
    requireInteger(reserved, 0, 3, "reserved");
    return packPreparedCharacterByCarry(prepareCharacter(character), reserved);
  }

  function encodeCharacter(character, options = {}) {
    const offset = options.offset === undefined ? 0 : options.offset;
    const reserved = options.reserved === undefined ? 0 : options.reserved;
    requireInteger(offset, 0, 13, "offset");
    requireInteger(reserved, 0, 3, "reserved");

    const prepared = prepareCharacter(character);
    const baseDigits = packPreparedCharacter(prepared, reserved);
    const invalidBaseIndex = baseDigits.findIndex(
      (digit) => !Number.isInteger(digit) || digit < 0 || digit > 63,
    );
    if (invalidBaseIndex !== -1) {
      throw fail("INVALID_ENCODER_INPUT", "生成的基础数字超出 0～63", {
        position: invalidBaseIndex + 1,
        value: baseDigits[invalidBaseIndex],
      });
    }

    // 规范明确禁止在这里对 64 取模。
    const passwordDigits = baseDigits.map((digit) => digit + offset);
    passwordDigits.push(offset);
    const checksum =
      (passwordDigits.reduce((sum, digit) => sum + digit, 0) + 27) % 64;
    passwordDigits.push(checksum);

    const password = passwordDigits.map(passwordNumberToChar).join("");
    return {
      password,
      baseDigits,
      passwordDigits,
      offset,
      reserved,
      officialStandard: OFFICIAL_OFFSETS.includes(offset) && reserved === 0,
    };
  }

  function encodeOfficialVariants(character) {
    return OFFICIAL_OFFSETS.map((offset) =>
      encodeCharacter(character, { offset, reserved: 0 }),
    );
  }

  function encodeAllAcceptedVariants(character) {
    const variants = [];
    for (let reserved = 0; reserved <= 3; reserved += 1) {
      for (let offset = 0; offset <= 13; offset += 1) {
        variants.push(encodeCharacter(character, { offset, reserved }));
      }
    }
    return variants;
  }

  function decodePassword(password) {
    try {
      if (typeof password !== "string") {
        throw fail("INVALID_LENGTH", "密码必须是包含 12 个字符的字符串", {
          actual: password,
        });
      }

      const characters = Array.from(password);
      if (characters.length !== 12) {
        throw fail("INVALID_LENGTH", "密码必须恰好包含 12 个字符", {
          expected: 12,
          actual: characters.length,
        });
      }

      const passwordDigits = characters.map((character, index) => {
        const digit = passwordCharToNumber(character);
        if (digit === undefined) {
          throw fail(
            "INVALID_PASSWORD_CHAR",
            `密码第 ${index + 1} 位不是有效密码字符`,
            { position: index + 1, value: character },
          );
        }
        return digit;
      });

      const expectedChecksum =
        (passwordDigits
          .slice(0, 11)
          .reduce((sum, digit) => sum + digit, 0) +
          27) %
        64;
      if (passwordDigits[11] !== expectedChecksum) {
        throw fail("CHECKSUM_MISMATCH", "密码校验位不正确", {
          position: 12,
          expected: expectedChecksum,
          actual: passwordDigits[11],
          value: passwordDigits[11],
        });
      }

      const offset = passwordDigits[10];
      if (offset < 0 || offset > 13) {
        throw fail("OFFSET_OUT_OF_RANGE", "整体偏移量不在 0～13", {
          position: 11,
          value: offset,
        });
      }

      const baseDigits = passwordDigits
        .slice(0, 10)
        .map((digit) => digit - offset);
      const invalidBaseIndex = baseDigits.findIndex(
        (digit) => digit < 0 || digit > 63,
      );
      if (invalidBaseIndex !== -1) {
        throw fail("BASE_DIGIT_OUT_OF_RANGE", "去除偏移后的基础数字超出 0～63", {
          position: invalidBaseIndex + 1,
          value: baseDigits[invalidBaseIndex],
        });
      }

      const [x1, x2, x3, x4, x5, x6, x7, x8, x9, x10] = baseDigits;
      const bloodCoordinate = Math.floor(x1 / 16);
      const nameCoordinates = [
        16 * (x1 % 16) + Math.floor(x2 / 4),
        64 * (x2 % 4) + x3,
        4 * x4 + Math.floor(x5 / 16),
        16 * (x5 % 16) + Math.floor(x6 / 4),
        64 * (x6 % 4) + x7,
      ];
      const levelCoordinate = Math.floor(x8 / 2);
      const month = 8 * (x8 % 2) + Math.floor(x9 / 8);
      const day = 4 * (x9 % 8) + Math.floor(x10 / 16);
      const jobCoordinate = Math.floor((x10 % 16) / 4);
      const reserved = x10 % 4;

      const name = nameCoordinates
        .map((coordinate, index) => {
          const character = nameCoordinateToChar(coordinate);
          if (character === undefined) {
            throw fail(
              "INVALID_NAME_COORDINATE",
              `名字第 ${index + 1} 格的坐标没有对应字符`,
              { position: index + 1, value: coordinate },
            );
          }
          return character;
        })
        .join("");

      return {
        ok: true,
        character: {
          name,
          blood: BLOOD_TYPES[bloodCoordinate],
          level: levelCoordinate + 1,
          month,
          day,
          job: JOBS[jobCoordinate],
        },
        offset,
        reserved,
        officialStandard: OFFICIAL_OFFSETS.includes(offset) && reserved === 0,
        baseDigits,
        passwordDigits,
        nameCoordinates,
      };
    } catch (error) {
      if (error instanceof PasswordCodecError) return error.toJSON();
      throw error;
    }
  }

  function validatePassword(password) {
    return decodePassword(password);
  }

  return Object.freeze({
    PasswordCodecError,
    encodeCharacter,
    encodeOfficialVariants,
    encodeAllAcceptedVariants,
    decodePassword,
    validatePassword,
    calculateBaseDigits,
    calculateBaseDigitsByCarry,
  });
});
