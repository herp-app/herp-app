module.exports = {
  extensionsToTreatAsEsm: ['.ts', '.tsx'],
  clearMocks: true,
  testEnvironment: 'node',
  testTimeout: 20000,
  roots: ['<rootDir>/src'],
  testMatch: ['**/?(*.)+(spec|test).[tj]s?(x)'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        diagnostics: false,
        useESM: true,
        tsconfig: 'tsconfig.jest.json',
      },
    ],
  },
};
