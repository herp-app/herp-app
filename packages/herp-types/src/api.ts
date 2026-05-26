export interface RestApiQueryString {
    populate?: string | string[], 
    populateLevel?: number; 
    limit?: number, 
    skip?: number, 
    sort?: string, 
    filter?: string 
}