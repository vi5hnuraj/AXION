/* eslint-disable */
// Types for the Worker environment. Regenerate with `npx wrangler types` after a config change.
interface __BaseEnv_Env {
	AXION_DB: D1Database;
	ASSETS: Fetcher;
	CHAIN_ID: "44005";
	CONFIRMATIONS: "1";
	ISSUER: "test";
	VOUCHER_PROVIDER: "mock" | "token";
	SERVICE_ENS_NAME: "aevumpay.eth";
	DEMO_AGENT_NAME: "shopper4.aevumpay.eth";
	AGENT_REGISTRY: "db" | "ens";
	ESCROW_ADDRESS: string;
	USDC_ADDRESS: string;
	AGENT_ORDERS_PER_MINUTE: string;
}
declare namespace Cloudflare {
	interface GlobalProps {
		mainModule: typeof import("./cloudflare/worker");
	}
	interface Env extends __BaseEnv_Env {}
}
interface Env extends __BaseEnv_Env {}
type StringifyValues<EnvType extends Record<string, unknown>> = {
	[Binding in keyof EnvType]: EnvType[Binding] extends string ? EnvType[Binding] : string;
};
declare namespace NodeJS {
	interface ProcessEnv extends StringifyValues<Pick<Cloudflare.Env, "CHAIN_ID" | "CONFIRMATIONS" | "ISSUER" | "VOUCHER_PROVIDER" | "SERVICE_ENS_NAME" | "DEMO_AGENT_NAME" | "AGENT_REGISTRY" | "ESCROW_ADDRESS" | "USDC_ADDRESS" | "AGENT_ORDERS_PER_MINUTE">> {}
}
declare module "*.txt" {
	const value: string;
	export default value;
}
declare module "*.html" {
	const value: string;
	export default value;
}
declare module "*.sql" {
	const value: string;
	export default value;
}
declare module "*.bin" {
	const value: ArrayBuffer;
	export default value;
}
declare module "*.wasm" {
	const value: WebAssembly.Module;
	export default value;
}
declare module "*.wasm?module" {
	const value: WebAssembly.Module;
	export default value;
}
