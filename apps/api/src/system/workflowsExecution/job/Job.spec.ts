import { jest } from '@jest/globals';
import TestSetup from "../../../../test/TestSetup.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";

// Mock consoleLog - must be before any import that transitively uses helper
jest.unstable_mockModule('../../utils/helper', () => {
    return {
      default: jest.fn().mockImplementation(() => {
        return {
          consoleLog: jest.fn(),
        };
      }),
      consoleLog: jest.fn(),
      consoleWarn: jest.fn(),
      consoleError: jest.fn(),
    };
  });

const { consoleError, consoleLog, consoleWarn } = await import("../../utils/helper.js");
const { default: JobSchema } = await import("./JobSchema.js");
const { default: JobService } = await import("./JobService.js");

describe("Tests Job instance", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });
    beforeEach(async () => {
        await test.beforeEach();
        test.spy(JobService.getInstance(), "updateJob").mockImplementation(jest.fn());
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });

    it("should log an success message", async () => {
        const job = new JobSchema().build(ContentGenerator.workflows.job());

        job.log({
            callPath: "node1.node2",
            message: "an info message",
            nodeId: "id",
            data: {
                text: "Hello World",
            }
        });

        expect(job.logs).toHaveLength(1);
        expect(job.logs[0].type).toEqual("success");
        expect(consoleLog).toHaveBeenCalled();
        expect(test.mocks.JobService.updateJob).toHaveBeenCalled();
    });

    it("should log an info message", async () => {
        const job = new JobSchema().build(ContentGenerator.workflows.job());

        job.logInfo({
            callPath: "node1.node2",
            message: "an info message",
            nodeId: "id",
            data: {
                text: "Hello World",
            }
        });

        expect(job.logs).toHaveLength(1);
        expect(job.logs[0].type).toEqual("info");
        expect(consoleLog).toHaveBeenCalled();
        expect(test.mocks.JobService.updateJob).toHaveBeenCalled();
    });

    it("should log an warning message", async () => {
        const job = new JobSchema().build(ContentGenerator.workflows.job());

        job.logWarning({
            callPath: "node1.node2",
            message: "an info message",
            nodeId: "id",
            data: {
                text: "Hello World",
            }
        });

        expect(job.logs).toHaveLength(1);
        expect(job.logs[0].type).toEqual("warning");
        expect(consoleWarn).toHaveBeenCalled();
        expect(test.mocks.JobService.updateJob).toHaveBeenCalled();
    });

    it("should log an error message", async () => {
        const job = new JobSchema().build(ContentGenerator.workflows.job());

        job.logError({
            callPath: "node1.node2",
            message: "an info message",
            nodeId: "id",
            data: {
                text: "Hello World",
            }
        });

        expect(job.logs).toHaveLength(1);
        expect(job.logs[0].type).toEqual("error");
        expect(consoleError).toHaveBeenCalled();
        expect(test.mocks.JobService.updateJob).toHaveBeenCalled();
    });
});
