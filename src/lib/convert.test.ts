import { describe, expect, it } from "vitest";
import { htmlToBlocks } from "./convert.js";

const blocks = (html: string) => htmlToBlocks(html).blocks;

describe("HTML converter", () => {
  it("title and source image labels", () => {
    expect(htmlToBlocks('<title>A &amp; B</title><img src="images/a.png" alt="Original"><figure><img src="images/b.png"><figcaption>Source caption</figcaption></figure><img src="images/c.png">')).toMatchObject({
      title: "A & B", blocks: ['![Original](images/a.png)', '![Source caption](images/b.png)\n\nSource caption', '![](images/c.png)'],
    });
  });
  it("linked local image", () => {
    expect(blocks('<a href="https://example.com"><img src="images/x.png"></a>')).toEqual(['[![](images/x.png)](https://example.com)']);
  });
  it("media labels and sources", () => {
    expect(blocks('<audio title="Listen"><source src="https://a.test/a.mp3"></audio><video aria-label="Watch" src="https://a.test/v.mp4"></video><iframe src="https://www.youtube.com/embed/123"></iframe>')).toEqual([
      '[Audio: Listen](https://a.test/a.mp3)', '[Video: Watch](https://a.test/v.mp4)', '[Video](https://www.youtube.com/embed/123)',
    ]);
    expect(blocks('<figure><audio src="a.mp3"></audio><figcaption>Recorded talk</figcaption></figure>')).toEqual(['[Audio: Recorded talk](a.mp3)\n\nRecorded talk']);
  });
  it("known players and other embeds", () => {
    for (const host of ['youtube-nocookie.com', 'youtu.be', 'player.vimeo.com', 'fast.wistia.net', 'www.loom.com']) {
      expect(blocks(`<iframe src="https://${host}/123"></iframe>`)[0]).toContain('[Video]');
    }
    for (const host of ['w.soundcloud.com', 'open.spotify.com']) {
      expect(blocks(`<iframe src="https://${host}/123"></iframe>`)[0]).toContain('[Audio]');
    }
    expect(blocks('<iframe title="Widget" src="https://unknown.test/widget"></iframe><iframe></iframe>')).toEqual(['[Embed: Widget](https://unknown.test/widget)']);
    expect(blocks('<iframe src="https://youtube.com.evil.test/widget"></iframe>')[0]).toContain('[Embed]');
  });
  it("GFM table and caption", () => {
    const result = blocks('<table><caption>Data</caption><tr><th>Head</th></tr><tr><td>A | B<br>C</td></tr></table>');
    expect(result).toEqual(['Data', '| Head     |\n| -------- |\n| A \\| B C |']);
  });
  it("adjacent emphasis", () => {
    expect(blocks('<p><em>subtrac</em><em>t, more</em></p>')).toEqual(['*subtract, more*']);
  });
  it("figures remain separate groups", () => {
    expect(blocks('<figure><img src="images/a.png"><figcaption>A</figcaption></figure><figure><img src="images/b.png"><figcaption>B</figcaption></figure><p>After</p>')).toEqual([
      '![A](images/a.png)\n\nA', '![B](images/b.png)\n\nB', 'After',
    ]);
  });
  it("nested list and fenced code", () => {
    expect(blocks('<ul><li>Parent<p>More</p><ul><li>Child</li></ul></li></ul><pre><code>a\n\nb</code></pre>')).toEqual([
      '* Parent\n\n  More\n\n  * Child', '```\na\n\nb\n```',
    ]);
  });
});
