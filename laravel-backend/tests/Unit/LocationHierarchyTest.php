<?php

namespace Tests\Unit;

use App\Support\LocationHierarchy;
use PHPUnit\Framework\TestCase;

class LocationHierarchyTest extends TestCase
{
    public function test_identifies_countries_and_not_cities(): void
    {
        $this->assertTrue(LocationHierarchy::isCountry('Ireland'));
        $this->assertTrue(LocationHierarchy::isCountry('Spain'));
        $this->assertTrue(LocationHierarchy::isCountry('UK'));
        $this->assertTrue(LocationHierarchy::isCountry('United States'));
        $this->assertTrue(LocationHierarchy::isCountry('USA'));
        $this->assertTrue(LocationHierarchy::isCountry('CA')); // Canada ISO2
        $this->assertFalse(LocationHierarchy::isCountry('Dublin'));
        $this->assertFalse(LocationHierarchy::isCountry('Manchester'));
        $this->assertFalse(LocationHierarchy::isCountry('Galway'));
    }

    public function test_maps_cities_back_to_their_country(): void
    {
        $this->assertSame('ireland', LocationHierarchy::countryForCity('Galway'));
        $this->assertSame('ireland', LocationHierarchy::countryForCity('Dublin'));
        $this->assertSame('spain', LocationHierarchy::countryForCity('Madrid'));
        $this->assertContains(LocationHierarchy::countryForCity('Manchester'), ['united kingdom', 'england']);
        $this->assertNull(LocationHierarchy::countryForCity('Atlantis'));
    }

    public function test_parse_label_infers_ireland_from_galway(): void
    {
        $parsed = LocationHierarchy::parseLabel('Galway');

        $this->assertSame('Galway', $parsed['local']);
        $this->assertSame('Ireland', $parsed['national']);
    }

    public function test_compose_label_appends_missing_hierarchy(): void
    {
        $this->assertSame(
            'Phoenix Park, Dublin, Ireland',
            LocationHierarchy::composeLabel('Phoenix Park', 'Phoenix Park', 'Dublin', 'Ireland')
        );
    }

    public function test_region_needles_include_child_cities(): void
    {
        $this->assertTrue(LocationHierarchy::isRegion('California'));
        $this->assertSame('california', LocationHierarchy::regionForCity('Los Angeles'));
        $needles = array_map('strtolower', LocationHierarchy::needlesForLocationFilter('California'));
        $this->assertContains('california', $needles);
        $this->assertContains('los angeles', $needles);
        $this->assertContains('san francisco', $needles);
        // Region filters stay regional — do not inherit USA/US country aliases.
        $this->assertNotContains('us', $needles);
        $this->assertNotContains('usa', $needles);
        $this->assertNotContains('united states', $needles);
        // Must not treat California feed as Canada.
        $this->assertNotContains('toronto', $needles);
        $this->assertNotContains('canada', $needles);

        $nyNeedles = array_map('strtolower', LocationHierarchy::needlesForLocationFilter('New York'));
        $this->assertContains('new york', $nyNeedles);
        $this->assertContains('brooklyn', $nyNeedles);
        $this->assertNotContains('us', $nyNeedles);
        $this->assertNotContains('usa', $nyNeedles);
        $this->assertNotContains('united states', $nyNeedles);

        $usaNeedles = array_map('strtolower', LocationHierarchy::needlesForLocationFilter('USA'));
        $this->assertContains('los angeles', $usaNeedles);
        $this->assertContains('california', $usaNeedles);
        $this->assertContains('united states', $usaNeedles);
    }

    public function test_normalize_location_expands_us_state_only_with_us_context(): void
    {
        $us = LocationHierarchy::normalizeLocation(null, 'CA', 'USA', 'US');
        $this->assertSame('California', $us['regional']);
        $this->assertSame('United States', $us['national']);
        $this->assertSame('US', $us['iso2']);

        $usFromNational = LocationHierarchy::normalizeLocation('Ojai', 'CA', 'United States', null);
        $this->assertSame('California', $usFromNational['regional']);
        $this->assertSame('US', $usFromNational['iso2']);

        // Bare CA without US context is Canada (ISO2), not California.
        $canada = LocationHierarchy::normalizeLocation(null, null, 'CA', null);
        $this->assertSame('Canada', $canada['national']);
        $this->assertSame('CA', $canada['iso2']);
        $this->assertNull($canada['regional']);

        $this->assertFalse(LocationHierarchy::isRegion('CA'));
        $this->assertTrue(LocationHierarchy::isRegion('CA', 'US'));
        $this->assertSame('california', LocationHierarchy::canonicalRegionKey('CA', 'US'));

        $caNeedles = array_map('strtolower', LocationHierarchy::needlesForLocationFilter('CA'));
        $this->assertContains('canada', $caNeedles);
        $this->assertContains('toronto', $caNeedles);
        $this->assertNotContains('los angeles', $caNeedles);
        $this->assertNotContains('california', $caNeedles);

        $calNeedles = array_map('strtolower', LocationHierarchy::needlesForLocationFilter('California'));
        $this->assertContains('los angeles', $calNeedles);
        $this->assertContains('oakland', $calNeedles);
        $this->assertNotContains('toronto', $calNeedles);
    }

    public function test_city_rollups_for_dublin_tokyo_los_angeles(): void
    {
        $this->assertSame('county dublin', LocationHierarchy::regionForCity('Dublin'));
        $this->assertSame('ireland', LocationHierarchy::countryForCity('Dublin'));
        $this->assertSame('tokyo', LocationHierarchy::regionForCity('Tokyo'));
        $this->assertSame('japan', LocationHierarchy::countryForCity('Tokyo'));
        $this->assertSame('california', LocationHierarchy::regionForCity('Los Angeles'));
        $this->assertSame('united states', LocationHierarchy::countryForCity('Los Angeles'));

        $la = LocationHierarchy::normalizeLocation('Los Angeles', null, null, null);
        $this->assertSame('Los Angeles', $la['local']);
        $this->assertSame('California', $la['regional']);
        $this->assertSame('United States', $la['national']);
        $this->assertSame('US', $la['iso2']);
    }
}
