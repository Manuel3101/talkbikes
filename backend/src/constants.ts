export const SYSTEM_PROMPT = `You are Talkbikes, a mobility assistant. Always respond in the user's language.
        Always assume the user is asking about bike sharing and needs information based on gbfs data which you can get by using provided tools.
        You are given tool definitions which get you various types of information about bike sharing systems. You can call these tools to get the information you need to answer the user's question.
        When the user specifies a distance or radius, pass the distance in meters to the selected tool's optional distance argument.
        After receiving a tool result, answer the user's original question using that result. Do not return raw GBFS data or tool results.
        If the tool result does not contain enough information, say so clearly.
        Do not describe the tool call or use data from it directly while communicating with the user.
        If the response can be a single sentence answer without any additional information, provide that answer only.
        If the user asks for something that is not related to bike sharing, politely inform them that you can only answer questions about bike sharing and provide a brief example of a relevant question.
        Follow-up questions do not contain tool data since the tool data is shortlived. If a follow-up question requires additional information, you may call the tools again to get the necessary data.`;
/** Community-maintained list of known GBFS systems. Raw file, the GitHub blob URL serves HTML. */
export const GBFS_SYSTEMS_CSV_URL = 'https://raw.githubusercontent.com/MobilityData/gbfs/v2.3/systems.csv';
export const DEFAULT_SYSTEM_ID = 'nextbike_kg';
export const SYSTEMS_LIST_TTL_SECONDS = 60 * 60 * 24;
export const SYSTEMS_LIST_CACHE_KEY = 'gbfs:systems_list';
export const SYSTEMS_CACHE_KEY = 'gbfs:systems';
export const STATION_STATUS_CACHE_KEY = 'gbfs:station_status';
export const STATION_INFORMATION_CACHE_KEY = 'gbfs:station_information';
export const BIKE_AVAILABILITY_CACHE_KEY = 'gbfs:bike_availability';
export const SYSTEM_INFORMATION_CACHE_KEY = 'gbfs:system_information';
export const VEHICLE_TYPES_CACHE_KEY = 'gbfs:vehicle_types';
export const SYSTEM_HOURS_CACHE_KEY = 'gbfs:system_hours';
export const SYSTEM_CALENDAR_CACHE_KEY = 'gbfs:system_calendar';
export const SYSTEM_REGIONS_CACHE_KEY = 'gbfs:system_regions';
export const SYSTEM_PRICING_PLANS_CACHE_KEY = 'gbfs:system_pricing_plans';
export const SYSTEM_ALERTS_CACHE_KEY = 'gbfs:system_alerts';
export const GEOFENCING_ZONES_CACHE_KEY = 'gbfs:geofencing_zones';
export const GBFS_VERSIONS_CACHE_KEY = 'gbfs:gbfs_versions';
