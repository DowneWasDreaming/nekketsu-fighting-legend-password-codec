(function initMappings(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.NekketsuMappings = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createMappings() {
  "use strict";

  const PASSWORD_CHAR_STRING =
    "ぁあぃいぅうぇえぉおかがきぎくぐけげこごさざしじすずせぜそぞただちぢっつづてでとどなにぬねのはばぱひびぴふぶぷへべぺほぼぽまみむめもゃやゅゆょよらりるれろ";
  const PASSWORD_CHARS = Object.freeze(Array.from(PASSWORD_CHAR_STRING));
  const OFFICIAL_OFFSETS = Object.freeze([0, 1, 4, 5, 8, 9, 12, 13]);
  const BLOOD_TYPES = Object.freeze(["A", "B", "O", "AB"]);
  const JOBS = Object.freeze(["格斗家", "武术家", "功夫家", "柔道家"]);

  if (PASSWORD_CHARS.length !== 77) {
    throw new Error("密码字符表必须恰好包含 77 个字符");
  }

  const passwordCharToNumberMap = new Map(
    PASSWORD_CHARS.map((character, index) => [character, index]),
  );

  const nameCharToCoordinateMap = new Map([
    [" ", 0],
    ["ー", 11],
    ...PASSWORD_CHARS.map((character, index) => [character, index + 49]),
    ["わ", 127],
    ["を", 130],
    ["ん", 131],
  ]);
  const coordinateToNameCharMap = new Map(
    Array.from(nameCharToCoordinateMap, ([character, coordinate]) => [coordinate, character]),
  );

  const NAME_CHARS = Object.freeze(Array.from(nameCharToCoordinateMap.keys()));

  function passwordNumberToChar(number) {
    return Number.isInteger(number) ? PASSWORD_CHARS[number] : undefined;
  }

  function passwordCharToNumber(character) {
    return passwordCharToNumberMap.get(character);
  }

  function nameCharToCoordinate(character) {
    return nameCharToCoordinateMap.get(character);
  }

  function nameCoordinateToChar(coordinate) {
    return coordinateToNameCharMap.get(coordinate);
  }

  return Object.freeze({
    PASSWORD_CHAR_STRING,
    PASSWORD_CHARS,
    OFFICIAL_OFFSETS,
    BLOOD_TYPES,
    JOBS,
    NAME_CHARS,
    passwordNumberToChar,
    passwordCharToNumber,
    nameCharToCoordinate,
    nameCoordinateToChar,
  });
});
