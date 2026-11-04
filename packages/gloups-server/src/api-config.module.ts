import { readConfig } from "@api/config";
import { ConfigModule, registerAs } from "@nestjs/config";

const apiConfiguration = registerAs("api", () => readConfig(process.env));

export const API_CONFIG = apiConfiguration.KEY;
export const ApiConfigModule = ConfigModule.forFeature(apiConfiguration);
