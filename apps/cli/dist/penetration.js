"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g;
    return g = { next: verb(0), "throw": verb(1), "return": verb(2) }, typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
var axios_1 = __importDefault(require("axios"));
var chalk_1 = __importDefault(require("chalk"));
var clui_1 = __importDefault(require("clui"));
var asciichart = __importStar(require("asciichart"));
axios_1.default.interceptors.request.use(function (x) {
    if (x.meta) {
        x.meta.requestStartedAt = new Date().getTime();
        return x;
    }
    x.meta = {
        requestStartedAt: new Date().getTime(),
    };
    return x;
});
axios_1.default.interceptors.response.use(function (x) {
    var _a;
    if (x.config.meta) {
        x.responseTime = new Date().getTime() - ((_a = x.config) === null || _a === void 0 ? void 0 : _a.meta.requestStartedAt);
    }
    return x;
}, 
// Handle 4xx & 5xx responses
function (x) {
    x.responseTime = new Date().getTime() - x.config.meta.requestStartedAt;
    throw x;
});
var penetration = function (args) { return __awaiter(void 0, void 0, void 0, function () {
    var requests, url, user, password, endpoint, result, doing, authToken, response, e_1, i, res, e_2, average, min, max, requestTimes, chart, chunk, i, temparray, chunkAverge;
    return __generator(this, function (_a) {
        switch (_a.label) {
            case 0:
                requests = args.requests, url = args.url, user = args.user, password = args.password;
                endpoint = args.endpoint.replace(/^\/+/, '');
                result = {
                    average: 0,
                    requests: [],
                };
                doing = new clui_1.default.Spinner("Lets test...", ['⣾', '⣽', '⣻', '⢿', '⡿', '⣟', '⣯', '⣷']);
                doing.start();
                _a.label = 1;
            case 1:
                _a.trys.push([1, 3, , 4]);
                return [4 /*yield*/, axios_1.default.post(url + "/users/login", { email: user, password: password }, {
                        headers: {
                            "Content-Type": "application/json; charset=utf-8",
                        },
                    })];
            case 2:
                response = _a.sent();
                authToken = "Bearer " + response.data.token;
                return [3 /*break*/, 4];
            case 3:
                e_1 = _a.sent();
                console.log(chalk_1.default.red("Could not login with given credentials", e_1));
                return [2 /*return*/];
            case 4:
                i = 0;
                _a.label = 5;
            case 5:
                if (!(i < requests)) return [3 /*break*/, 10];
                _a.label = 6;
            case 6:
                _a.trys.push([6, 8, , 9]);
                return [4 /*yield*/, axios_1.default.get(url + "/" + endpoint, {
                        headers: {
                            'Authorization': authToken,
                        }
                    })];
            case 7:
                res = _a.sent();
                doing.message("Request ".concat(i, "/").concat(requests, " in ").concat(res.responseTime, "ms       "));
                result.requests.push({
                    time: res.responseTime,
                });
                return [3 /*break*/, 9];
            case 8:
                e_2 = _a.sent();
                doing.stop();
                console.log("Could not reach ".concat(url + "/" + endpoint));
                return [2 /*return*/];
            case 9:
                i++;
                return [3 /*break*/, 5];
            case 10:
                doing.message("done");
                doing.stop();
                average = result.requests.map(function (item) { return item.time; }).reduce(function (a, value) { return value + a; }) / result.requests.length;
                min = __spreadArray(__spreadArray([], [], false), result.requests, true).sort(function (a, b) { return (a.time - b.time); })[0].time;
                max = __spreadArray(__spreadArray([], [], false), result.requests, true).sort(function (a, b) { return (b.time - a.time); })[0].time;
                console.log(chalk_1.default.cyan("Results are:"));
                console.log("Requests to ".concat(chalk_1.default.cyan(url + "/" + endpoint)));
                console.log("Number of requests: ".concat(chalk_1.default.cyan(requests)));
                console.log("Average Time for Requests: ".concat(chalk_1.default.cyan(average), " ms"));
                console.log("Min Time for Requests: ".concat(chalk_1.default.cyan(min), " ms"));
                console.log("Max Time for Requests: ".concat(chalk_1.default.cyan(max), " ms"));
                requestTimes = result.requests.map(function (item) { return item.time; });
                chart = [];
                chunk = Math.round(requestTimes.length / 50);
                for (i = 0; i < requestTimes.length; i += chunk) {
                    temparray = requestTimes.slice(i, i + chunk);
                    chunkAverge = temparray.reduce(function (a, value) { return value + a; }) / temparray.length;
                    chart.push(chunkAverge);
                    // do whatever
                }
                console.log(asciichart.plot(chart));
                return [2 /*return*/];
        }
    });
}); };
exports.default = penetration;
