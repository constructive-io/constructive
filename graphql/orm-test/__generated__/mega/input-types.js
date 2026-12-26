"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.connectionFieldsMap = void 0;
// ============ Connection Fields Map ============
exports.connectionFieldsMap = {
    "Location": {
        "amenities": "Amenity",
        "tags": "Tag",
        "locationAmenities": "LocationAmenity",
        "category": {
            one: "Category"
        }
    },
    "Amenity": {
        "locations": "Location",
        "locationAmenities": "LocationAmenity"
    },
    "LocationAmenity": {
        "amenity": {
            one: "Amenity"
        },
        "location": {
            one: "Location"
        }
    },
    "Tag": {
        "location": {
            one: "Location"
        }
    },
    "Category": {
        "locations": "Location"
    }
};
