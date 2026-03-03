// Gemini extraction utilities retained for future reference.
// import { GoogleGenAI, Type } from "@google/genai";
// import { TargetFormat } from '@/types/gmail';
//
// // Lazy initialization of GoogleGenAI to avoid browser API key issues
// let ai: GoogleGenAI | null = null;
//
// const getAI = () => {
//   if (!ai) {
//     const apiKey = process.env.NEXT_PUBLIC_GEMINI_API_KEY;
//     if (!apiKey) {
//       throw new Error('Gemini API key not found. Please set NEXT_PUBLIC_GEMINI_API_KEY environment variable.');
//     }
//     ai = new GoogleGenAI({ apiKey });
//   }
//   return ai;
// };
//
// const responseSchema = {
//     type: Type.OBJECT,
//     properties: {
//         contact: {
//             type: Type.OBJECT,
//             properties: {
//                 first_name: { type: Type.STRING, description: "The contact's first name." },
//                 last_name: { type: Type.STRING, description: "The contact's last name." },
//                 phone: { type: Type.STRING, description: "The contact's phone number." },
//                 email: { type: Type.STRING, description: "The contact's email address." },
//                 city: { type: Type.STRING, description: "The contact's city." },
//                 state: { type: Type.STRING, description: "The contact's state." },
//             },
//         },
//         vehicle: {
//             type: Type.OBJECT,
//             properties: {
//                 make: { type: Type.STRING, description: "The make of the vehicle (e.g., Toyota)." },
//                 model: { type: Type.STRING, description: "The model of the vehicle (e.g., Fortuner)." },
//                 variant: { type: Type.STRING, description: "The specific variant of the model." },
//                 fuel: { type: Type.STRING, description: "The fuel type (e.g., Petrol, Diesel)." },
//                 transmission: { type: Type.STRING, description: "The transmission type (e.g., Automatic, Manual)." },
//                 color: { type: Type.STRING, description: "The color of the vehicle." },
//                 year: { type: Type.INTEGER, description: "The manufacturing year of the vehicle." },
//             },
//         },
//         budget: {
//             type: Type.OBJECT,
//             properties: {
//                 budget_min: { type: Type.INTEGER, description: "The minimum budget in whole rupees." },
//                 budget_max: { type: Type.INTEGER, description: "The maximum budget in whole rupees." },
//             },
//         },
//         meta: {
//             type: Type.OBJECT,
//             properties: {
//                 lead_source: { type: Type.STRING, description: "The source of the lead (e.g., CarDekho, Website)." },
//                 notes: { type: Type.STRING, description: "Any additional notes from the email." },
//             },
//         },
//     },
// };
//
// export const extractLeadDataFromEmail = async (emailBody: string): Promise<Partial<TargetFormat>> => {
//     try {
//         const aiInstance = getAI();
//         const response = await aiInstance.models.generateContent({
//             model: "gemini-2.5-flash",
//             contents: `Extract lead details from the following email content. All amounts should be in whole rupees. If a value is not present, use "Unknown" or a reasonable default.\n\n---\n\n${emailBody}`,
//             config: {
//                 responseMimeType: "application/json",
//                 responseSchema: responseSchema,
//             },
//         });
//
//         const jsonStr = response.text?.trim() || '';
//         if (!jsonStr) {
//             throw new Error("Empty response from AI");
//         }
//         const parsedData = JSON.parse(jsonStr);
//         return parsedData;
//
//     } catch (error) {
//         throw new Error("Failed to extract data using AI.");
//     }
// };

