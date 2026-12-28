CREATE SCHEMA knn_gis;
CREATE EXTENSION postgis SCHEMA knn_gis;
CREATE SCHEMA knn_test;

CREATE TABLE knn_test.places (
  id integer PRIMARY KEY,
  geom knn_gis.geometry(Point, 3857) NOT NULL,
  geog knn_gis.geography(Point, 4326) NOT NULL
);

CREATE INDEX places_geom_gist ON knn_test.places USING gist (geom);
CREATE INDEX places_geog_gist ON knn_test.places USING gist (geog);

CREATE DOMAIN knn_test.projected_point AS knn_gis.geometry(Point, 3857);
CREATE DOMAIN knn_test.boundary_point AS knn_test.projected_point;

CREATE TABLE knn_test.boundaries (
  id integer PRIMARY KEY,
  geom knn_test.boundary_point NOT NULL
);
INSERT INTO knn_test.boundaries VALUES (1, 'SRID=3857;POINT(1 0)');

COMMENT ON COLUMN knn_test.places.geom IS E'@spatialRelation matchingBounds boundaries.geom bbox_intersects_2d\n@spatialRelation matchingBoundsND boundaries.geom bbox_intersects_3d';

INSERT INTO knn_test.places VALUES
  (1, 'SRID=3857;POINT(3 0)', 'SRID=4326;POINT(3 0)'),
  (2, 'SRID=3857;POINT(1 0)', 'SRID=4326;POINT(1 0)'),
  (3, 'SRID=3857;POINT(-1 0)', 'SRID=4326;POINT(-1 0)');

CREATE TABLE knn_test.markers (
  id integer PRIMARY KEY,
  geom knn_gis.geometry(Point, 3857) NOT NULL,
  geom_distance integer NOT NULL
);
CREATE INDEX markers_geom_distance_idx ON knn_test.markers (geom_distance);
INSERT INTO knn_test.markers VALUES (1, 'SRID=3857;POINT(0 0)', 10), (2, 'SRID=3857;POINT(1 0)', 5);

COMMENT ON COLUMN knn_test.boundaries.geom IS '@spatialRelation matchingPlaces places.geom bbox_intersects_2d';
