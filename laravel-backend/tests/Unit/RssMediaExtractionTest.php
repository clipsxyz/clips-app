<?php

namespace Tests\Unit;

use App\Services\GazetteerRssIngestionService;
use ReflectionMethod;
use Tests\TestCase;

class RssMediaExtractionTest extends TestCase
{
    public function test_extracts_image_from_description_html_without_enclosure(): void
    {
        $xml = simplexml_load_string(<<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <item>
      <title>Sydney storm</title>
      <description><![CDATA[<p>Storm hits.</p><img src="https://cdn.example/sydney-storm.jpg" alt="storm" />]]></description>
      <content:encoded><![CDATA[<p>More copy</p>]]></content:encoded>
    </item>
  </channel>
</rss>
XML);
        $service = new GazetteerRssIngestionService;
        $method = new ReflectionMethod($service, 'extractRssMedia');
        $method->setAccessible(true);
        $media = $method->invoke($service, $xml->channel->item);

        $this->assertSame('image', $media['media_type']);
        $this->assertSame('https://cdn.example/sydney-storm.jpg', $media['media_url']);
        $this->assertSame('https://cdn.example/sydney-storm.jpg', $media['image_url']);
    }

    public function test_keeps_image_url_when_mp4_enclosure_present(): void
    {
        $xml = simplexml_load_string(<<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <item>
      <title>Clip</title>
      <description><![CDATA[<img src="https://cdn.example/poster.jpg" />]]></description>
      <enclosure url="https://cdn.example/clip.mp4" type="video/mp4" />
      <media:thumbnail url="https://cdn.example/thumb.jpg" />
    </item>
  </channel>
</rss>
XML);
        $service = new GazetteerRssIngestionService;
        $method = new ReflectionMethod($service, 'extractRssMedia');
        $method->setAccessible(true);
        $media = $method->invoke($service, $xml->channel->item);

        $this->assertSame('video', $media['media_type']);
        $this->assertSame('https://cdn.example/clip.mp4', $media['media_url']);
        $this->assertNotEmpty($media['image_url']);
        $this->assertNotEmpty($media['thumbnail_url']);
    }

    public function test_extracts_images_from_media_group(): void
    {
        $xml = simplexml_load_string(<<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <item>
      <title>ABC style</title>
      <description>Plain text only</description>
      <media:group>
        <media:content url="https://cdn.example/wide.jpg" medium="image" type="image/jpeg" width="862" height="485"/>
        <media:content url="https://cdn.example/default.jpg" medium="image" type="image/jpeg" isDefault="true"/>
        <media:thumbnail url="https://cdn.example/thumb.jpg"/>
      </media:group>
    </item>
  </channel>
</rss>
XML);
        $service = new GazetteerRssIngestionService;
        $method = new ReflectionMethod($service, 'extractRssMedia');
        $media = $method->invoke($service, $xml->channel->item);

        $this->assertSame('image', $media['media_type']);
        $this->assertSame('https://cdn.example/default.jpg', $media['media_url']);
        $this->assertSame('https://cdn.example/default.jpg', $media['image_url']);
    }

    public function test_extracts_mp4_from_html_source_tag(): void
    {
        $xml = simplexml_load_string(<<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Embedded</title>
      <description><![CDATA[<video controls><source src="https://cdn.example/embedded.mp4" type="video/mp4"></video>]]></description>
    </item>
  </channel>
</rss>
XML);
        $service = new GazetteerRssIngestionService;
        $method = new ReflectionMethod($service, 'extractRssMedia');
        $method->setAccessible(true);
        $media = $method->invoke($service, $xml->channel->item);

        $this->assertSame('video', $media['media_type']);
        $this->assertSame('https://cdn.example/embedded.mp4', $media['media_url']);
    }
}
