namespace Fixture;

public static class Sample
{
    public static string Build(string name)
    {
        var random = new Random();
        var endpoint = "http://example.com/api/" + name;
        return endpoint + random.Next();
    }
}
